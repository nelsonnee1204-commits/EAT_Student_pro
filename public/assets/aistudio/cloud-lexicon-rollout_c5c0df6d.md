# 云字典 V1.1 迁移与联调

依据 Student Pro 的 V1.1 契约 `8111624`。沿用项目已明确的数据库身份 `vocab_lexicon.vocab_id` 主键及 `lemma` 唯一约束。已有 SRS 外键继续指向 `vocab_id`。 `vocab_irregular_forms` 仍通过 `lemma` 指向唯一原形。

## 数据迁移与初始化

先在测试库构建并执行迁移。首次生产切换应在旧词汇写入暂停期间运行。命令在一笔事务中处理 003 建表、004 旧数据切换及 005 V1.1 增量。

```sh
pnpm build
pnpm --filter @eat/backend db:migrate-lexicon
pnpm --filter @eat/backend lexicon:seed --student-root /path/to/EAT_Student_pro
pnpm --filter @eat/backend lexicon:seed --student-root /path/to/EAT_Student_pro --apply
pnpm --filter @eat/backend lexicon:seed --student-root /path/to/EAT_Student_pro --syllabus /path/to/approved-syllabus.json --apply --synthesize --publish-oss
```

预检读取四篇教案、归一化词项，并用 ffmpeg 核对原始音频。单声道 MP3 在 24 kHz 或 48 kHz、码率不高于 48 kbps 时逐字节保留。超过 48 kbps 的音频降到 48 kbps。其他格式或声道不合格时转为单声道 MP3，已合格的采样率保留，其余使用 24 kHz。MP3 在修正声道或采样率时保留较低码率。源文件保持原样。没有词条可引用的词形映射延后导入。已入库词音沿用幂等导入规则，替换时走受控重录与发布。

`--syllabus` 接受经过教研核对的 JSON 数组，每项包含 `vocabId`、`lemma`、`pos`、`chinese`，可提供 `phonetic`、`englishDef`、`definitionChinese`、`collocation`、`exampleSentence`、`level`、`isPolyphone`、`expansion`。同一个 `vocabId` 只导入一次。提供学段目录时，现有教案新增的未纳入目录词标为扩展词。若未提供目录，四篇教案可作为演示核心快照。真实 4,500 词资料需要另行提供及审核。

`--synthesize` 使用现有 Azure Speech TTS 逐批补音。 `--publish-oss` 将已发布音频重推到镜像，并写入快照和清单。实际运行需要由服务端配置 `LEXICON_OSS_BUCKET`、`LEXICON_PUBLIC_BASE_URL`、`LEXICON_API_BASE_URL`、OSS 凭据及相关 TTS 参数。正式运行前请用测试账号核对 CDN 的 ETag、缓存头、匿名读及 CORS。

## 审校与发布

同一词项保存当前草稿字节和上一组已确认的公开字节及文本投影。教师可试听草稿，公开接口只提供已发布音频。 `PUT` 的 `expectedRowVersion` 与数据库不一致时返回 409。重录默认保存草稿，可以通过明确的 `syncImmediately` 确认立即发布。也可先用 `PUT` 审核，再从工作台触发增量发布。现有教案导入、发布、勘误保留人工审核的释义和拓展，学生端新包剥离 `expansion`。

镜像采用 `public/vocab-audio/v<版本>/<文件名>?v=<版本>`。对旧发布版本继续保留已有 OSS 对象，不在工作台展示历史版本。这个命名确保不可变缓存与旧下载链接不会读到新发音。即使 OSS 上传失败，已确认字节也保存在 DB，后台可继续同步。管理员全量恢复仅写公开音频和词典镜像。若 CDN 已缓存损坏内容，恢复后仍需刷新对应的 CDN 缓存。

快照正式导出已发布的核心词文本，省略拓展与 BYTEA。保证整个 gzip 保存成功后再更新清单。快照音频 URL 要等到镜像确认就绪后才会下发。教案包随已导出的词音引用带版本标记，对于发布时仍在补音的词，使用长期的公开 Backend 音频地址，补齐前此地址可能返回 404。

## 接口

| 方法与路径 | 参数与说明 |
| --- | --- |
| `GET /api/lexicon/manifest` | 清单包含版本、Gzip 地址、SHA-256、条目数及音频根地址 |
| `POST /api/dictionary/lookup` | 登录请求 `{"word":"obsidian"}`。结果含 `definitionChinese`、`audioUrl` 和 `pronunciations`。成功响应始终带可服务的音频。词典、Gemini 或 TTS 不可用且没有已有字节时返回 503 |
| `GET /api/dictionary/audio/:vocabId` | 公开字节兜底。可传 `?v=1&pron=2`。跨域或原生端建议设置 `LEXICON_API_BASE_URL`，例如 `https://ihotelcloud.cn/eat` |
| `GET /api/lexicon/expansion/:vocabId` | 登录并检查会员权限。配置 `LEXICON_VIP_UIDS` 作为当前服务端权益来源。测试阶段可设 `LEXICON_EXPANSION_MEMBERS_ONLY=false`，登录后即可访问 |
| `GET /api/workbench/lexicon` | 检索支持 `dictTier`、`isCoreDict`、`unsyncedOss`、`isPolyphone`、`audioStatus`、`reviewStatus`、`pos` 和分页 |
| `GET /api/workbench/lexicon/:vocabId` | 可读取教师可编辑字段、拓展、`rowVersion` 及音频状态 |
| `GET /api/workbench/lexicon/:vocabId/audio` | 当前草稿试听，支持 `?pron=2`，禁用浏览器缓存 |
| `PUT /api/workbench/lexicon/:vocabId` | 例如 `{"expectedRowVersion":3,"chinese":"记录","reviewStatus":"approved"}` |
| `POST /api/workbench/lexicon/:vocabId/regenerate-audio` | `{"expectedRowVersion":3,"pron":1,"syncImmediately":false}` 调用 TTS，也可提供 `audioBase64` 上传 MP3 |
| `POST /api/workbench/lexicon/sync-oss` | `{"mode":"incremental"}` 发布已审核词并重试镜像。 `{"mode":"full"}` 限管理员，恢复对象并重建清单 |
| `POST/DELETE /api/workbench/lexicon/irregular-forms` | 新增可传 `{"surfaceForm":"sank","lemma":"sink","formType":"irregular_verb"}`，删除使用 `?surfaceForm=sank` |
| `POST /api/workbench/lexicon/rebuild-snapshot` | 立即重建已发布文本快照及清单 |

工作台沿用 `x-eat-auth-uid` 及教师或管理员角色校验。正式环境应复用可信认证边界来解析该身份头。Redis 仅存 JSON，不存字节。可配置 `REDIS_URL`、`GEMINI_API_KEY`、`LEXICON_GEMINI_MODEL` 和 `LEXICON_JOBS_ENABLED`，Redis 异常时继续使用 PostgreSQL。外部服务的耗时及配额以实测为准。

## 本地测试

```sh
pnpm build
pnpm typecheck
pnpm test
LEXICON_TEST_DATABASE_URL=postgres://... LEXICON_TEST_STUDENT_ROOT=/path/to/EAT_Student_pro \
  pnpm --filter @eat/backend test:lexicon
```

使用隔离 PostgreSQL 验证迁移和外键。HTTP 测试覆盖教师乐观锁、投影、草稿隔离、L3 从无词条到 DB 字节兜底、缓存及发布包剥离。真实 Redis、Gemini、TTS、OSS/CDN 需要各自的联调配置。
