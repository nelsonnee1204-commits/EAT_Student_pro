# Teacher Studio Backend 接入与 AI 开发交接 V1.0

核对日期：2026-11-20。依据当前源码核对，不代表所有界面功能均已验收。本文供其他 AI Coding 平台重构 Teacher Studio 使用，接口实施情况优先于需求提案。所有相对路径以 prj_EAT 为根目录。

## 1. 任务边界与技术

第一阶段实现教案库与课程管理；教师教学工作台（学生选课、计划、进度、批改、个性批注）另立阶段，不得声称已有完整接口。

前端：React、TypeScript、Vite、pnpm workspace。Backend：Node.js、NestJS、TypeScript，REST/JSON；PostgreSQL 通过 pg/Drizzle 访问，音轨和 gzip 发布包存储于私有阿里云 OSS。前端只访问 Backend 和其签名下载 URL，不直接访问 RDS、不持有 OSS 密钥。

Article=Lesson，是独立教案，可被零个或多个 Course 引用。course_articles 只保存关联、排序、阶段、必修属性。解除关联不删除教案。八类教学资源及稳定节点 ID 必须保留。不得重建一套互不兼容的数据库或用静态 Mock 假装联调成功。

## 2. 当前客户端分层与复用方式

```text
TeacherStudio.tsx / Catalog.tsx
    → services/articles.ts / services/courses.ts
    → apiClient.ts
    → @eat/api-client 的 EatApiClient.request()
    → Backend controller → service → RDS / OSS
```

| 文件 | 职责 |
| --- | --- |
| apps/teacher/src/apiClient.ts | 环境地址、每次请求动态读取并 trim 教师 UID、注入请求头 |
| apps/teacher/src/services/articles.ts | Article 路由、参数和返回类型 |
| apps/teacher/src/services/courses.ts | Course 与关联路由、参数和返回类型 |
| packages/api-client/src/index.ts | 浏览器安全的 HTTP 包装；拼接 URL、JSON 序列化、错误传播 |
| packages/api-contracts/src/index.ts | 公共契约；当前并未覆盖全部管理接口 |
| packages/content-schema/src/index.ts | AST 和双边界时间轴类型、校验器 |

两个页面只调用服务方法。不要重新把 fetch、路径和响应类型写回组件。注意 EatApiClient 的旧 get/send 方法错误信息较简略；Teacher 服务统一使用公开 request()，可保留服务器错误正文。

在现有 workspace 中的最小示例：

```ts
import { createApiClient } from './apiClient.js';
import { createArticlesService } from './services/articles.js';
import { createCoursesService } from './services/courses.js';

const api = createApiClient(() => currentTeacherUid);
const articles = createArticlesService(api);
const courses = createCoursesService(api);
const page = await articles.list({ search: '', page: '1', pageSize: '20' });
const detail = await articles.get(page.items[0].articleId);
const result = await articles.saveDraft(detail.article_id, {
  expectedRevision: detail.revision,
  articleAst: { ...detail.article_ast, title: '新标题' },
});
// 成功后更新 revision，或重新 get()；冲突时重新加载，不盲目覆盖。
```

独立 AI Studio 工程无法直接解析 workspace:*。可导入这些包并保留相同 monorepo 结构，或把浏览器安全的客户端/类型作为本地模块移植，调整 import 和构建配置。不能只拷贝 Teacher 页面而漏掉依赖包。

## 3. 运行与身份

在项目根目录开两个终端：

```sh
pnpm --filter @eat/backend start
pnpm --filter @eat/teacher dev
```

默认 Backend 为 http://localhost:3000，Teacher 为 http://localhost:5173（端口占用时以 Vite 输出为准）。共享包首次改动后先依次 build api-contracts、content-schema、api-client，再 build Teacher。新克隆项目先按根 packageManager 安装 pnpm 和依赖。

前端环境文件参照 apps/teacher/.env.example：

```dotenv
VITE_EAT_API_BASE_URL=http://localhost:3000
VITE_EAT_AUTH_UID=teacher.local
```

每个管理请求自动携带：

```http
Content-Type: application/json
x-eat-auth-uid: teacher.local
```

teacher.local 是已有开发教师身份标识，不是密码、JWT 或正式认证系统。后端检查 users 中账号 active 且角色 teacher/admin。POST /api/auth/login 请求 {"authUid":"teacher.local"} 返回 actor，但不签发 token；logout 当前只是返回成功，不能理解为会话撤销。正式认证需另立实现。

GET /health 可探测 Backend。AI Studio 云端 localhost 指其自身，不能直达 Mac；在线联调应配置可达 HTTPS Backend/隧道并核实 CORS，或将前端下载到 Mac 运行。不要为绕过网络问题伪造 API 成功。

## 4. 已实现的文章服务

下表 URL 均已含 /api。:id 需 encodeURIComponent。

| 服务方法 | HTTP 路由 | 参数 / 主要响应 |
| --- | --- | --- |
| list | GET /api/teacher/catalog/articles | search、difficulty、category、tag、status、audio、unassigned、page、pageSize；返回 items,total,page,pageSize |
| get | GET /api/teacher/catalog/articles/:id | 完整文章、八类资源、revision、关联 courses |
| create | POST /api/teacher/catalog/articles | {id,title}；返回 {articleId}，创建最小空 Draft |
| importDraft | POST /api/teacher/articles/import | 八类资源；返回 articleId,revision 和全局资源计数 |
| saveDraft | PATCH /api/teacher/articles/:id/draft | {expectedRevision,articleAst}；返回 revision |
| saveMetadata | PATCH /api/teacher/catalog/articles/:id/metadata | {expectedRevision,description,difficulty,category,tags}；返回 revision |
| saveTimeline | POST /api/teacher/articles/:id/audio-timeline/import | {expectedRevision,timeline}；返回 revision |
| uploadAudio | POST /api/teacher/articles/:id/audio/upload | {expectedRevision,filename,base64}；返回 revision,audioObjectKey |
| review | POST /api/teacher/articles/:id/submit-review | {expectedRevision}；返回 revision |
| publish | POST /api/teacher/articles/:id/publish | {expectedRevision}；返回 revision,publishVersion 等发布信息 |

检索参数：difficulty 是 A1–C2，空串表示不限；category 是单个分类文本；tag 是精确标签；status 为 draft/reviewed/published；audio 为 missing/uploaded；unassigned=true 表示零课程引用。按 updated_at 倒序，默认20条，pageSize 最大100。尚无分类/标签字典维护 API。

列表与详情命名不一致，必须显式映射：

| 列表字段 | 详情字段 |
| --- | --- |
| articleId | article_id |
| status | article_status |
| difficulty | difficulty_code |
| title / revision / description / category / tags | 同名 |
| hasAudio、courseCount | 从 audio_timeline.audioObjectKey、courses 推导 |

详情还返回 article_ast、audio_timeline、structure_mindmap、vocab_dictionary、patterns、difficult_sentences、cloze_exercises、reading_quiz。新空 Draft 的 audio_timeline 可能是 {}，不能假定已对齐。publish_version 等 PostgreSQL bigint 在部分原始查询中可能是字符串；前端需要显式规范化。

八资源导入请求示例结构（下列变量来自实际 JSON，不是字符串路径）：

```ts
await articles.importDraft({
  articleAst, audioTimeline, structure,
  vocabDictionary, patterns, difficultSentences,
  clozeExercises, readingQuiz,
});
```

资源类型参照共享 content-schema 和实际 Mock。patterns 导入兼容数组及 {patterns:[...]}，数据库保存数组。不要改变稳定 ID、Mark ref、sentenceId、segmentKey；后端检查引用。

### 4.1 音轨绑定与发布顺序

先 get(id) 加载 RDS 文章，再上传音轨。上传对象以 URL 中 Article ID 及 expectedRevision 定位，不以课程或文件名定位。base64 不含 data:audio/... 前缀。后端计算 SHA-256，必须与当前 timeline.audioSha256 一致；成功后才将 OSS 不可变对象 Key 写回该 Article。默认 JSON 请求上限16MB，原型 M4A约5.1MB，Base64后约6.8MB。

每条 Cue 保留独立 startMs/endMs，满足 0 <= startMs < endMs <= durationMs，不得从相邻句推导边界。换音轨必须同时提供匹配时间轴/hash。

保存 Draft → 保存匹配时间轴 → 上传音轨 → submit-review → publish。独立文章不必加入课程即可发布；学生目录只显示已发布文章。每次写入都使用最新 revision。revision 是并发版本，publishVersion 是发布包版本，schemaVersion 是数据格式版本，三者不可互换。

### 4.2 后端已有但 Teacher service 尚未包装

- POST /api/teacher/articles/:id/return-draft，{expectedRevision}：从 Reviewed 退回 Draft。
- POST /api/teacher/articles/:id/correct-and-publish：{expectedRevision,...受支持资源补丁}，仅 Published 受控勘误，新建发布版本。支持 articleAst、structureMindmap、audioTimeline、difficultSentences、patterns、vocabDictionary、clozeExercises、readingQuiz。
- POST /api/teacher/articles/:id/audio-jobs，{revision,audioSha256}；POST /api/teacher/audio-jobs/:jobId/result，{timeline}：有旧revision/hash覆盖防护，但不要误认为已有自动对齐执行器。
- GET /api/teacher/articles：旧版全量摘要列表，管理列表优先使用 catalog/articles。

Draft PATCH 当前仅持久化 AST/Timeline，不支持任意八类资源整体编辑。读取八资源不等于每一类已有独立编辑保存 API；完整编辑器需要先补齐服务端契约。Published 禁止普通 PATCH/metadata 修改。

## 5. 已实现的课程服务

| 服务方法 | HTTP 路由 | 请求与返回 |
| --- | --- | --- |
| list | GET /api/teacher/courses | Course[]，含 id,title,description,updatedAt,articleCount 等 |
| create | POST /api/teacher/courses | {id,title}；返回 id,title；后端还接受 subtitle,description,gradeLevel,level |
| articles | GET /api/teacher/catalog/courses/:id/articles | 包括 Draft/Reviewed 的文章数组，含 articleId,title,status,orderIndex,stage,isRequired |
| save | PATCH /api/teacher/catalog/courses/:id | {title,description,expectedUpdatedAt}；返回 {id} |
| associate | POST /api/teacher/courses/:id/articles | {articleId,orderIndex?,stage?,isRequired?}；upsert 单篇关联 |
| remove | DELETE /api/teacher/catalog/courses/:id/articles/:articleId | 返回 {ok:true}，仅删除关联 |

Course ID 需小写字母开头，允许小写字母、数字、连字符，总长3–64。Article ID允许字母、数字、下划线、连字符，最长64。创建前不要错误地使用同一套验证规则。

associate 缺省 orderIndex=0、stage=null、isRequired=true；修改单个关联属性时请传全其他当前值，避免缺省值覆盖。重复关联不增加行，成功后从后端刷新计数。课程编辑后重新 list 获取 updatedAt，再保存下一次修改。当前没有批量排序事务、课程删除或课程列表分页接口。

注意当前 TS Course.description 声明为 string，但数据库可能为 null；课程文章数组与 ArticleRow 也不完全同形。重构应改成独立精确 DTO 并保留 null 处理，不能只依赖现有静态类型。

## 6. 学生预览与签名下载

教师未发布预览应使用管理详情资源。学生接口不适合作为 Draft 预览入口。

- GET /api/courses/:courseId/articles：仅 Published 摘要，包含 packageEndpoint。
- GET /api/articles/:articleId/package：需有效开发身份，返回 manifest、audioTimeline、packageUrl，以及 package/audio 对象。
- package 含 url、sha256、compression=gzip、hashScope=uncompressed-json、expiresAt；audio 含 url、sha256、durationMs、contentType、expiresAt。URL有效24小时，刷新接口获得新签名，不把临时URL写进永久Package。
- 下载 gzip 后对解压 JSON 校验 package.sha256；音轨按原始字节校验 audio.sha256。

Backend CORS 不等于 OSS CORS。网页直接 fetch OSS 的包/音频还取决于桶 CORS 配置；已验证服务端签名下载及音频Range，但跨环境浏览器仍需实测。不要将签名URL写入日志或交接文档。

## 7. 错误与页面处理

| 情况 | 建议处理 |
| --- | --- |
| Failed to fetch | 检查 Backend进程、地址、浏览器CORS、HTTPS/本地网络，不先归咎于资源格式 |
| 401 / 403 | 身份缺失、停用或角色不足；提示用户重新选择有效身份 |
| 404 | 文章/课程不存在或学生读取未发布包；刷新列表 |
| 409 | revision/状态冲突、重复ID或部分输入校验；展示服务端信息并重新加载 |
| 413 | JSON/Base64太大；显示上传大小限制 |
| 500 | 保留用户未保存编辑，展示可重试提示，并查看Backend日志 |

接口尚未统一实现400/401/404语义；不要把设计期的理想错误码当成当前事实。request() 抛出的错误文本含 HTTP状态及服务端原始响应。禁止冲突时自动覆盖或悄悄重建 Article。

## 8. 提供给 AI 平台的资料清单

### 最小前端联调包（本次随交接ZIP提供）

1. 本文 + docs/教案管理与教师工作台_需求与设计_V1.0.md + AGENTS.md。
2. apps/teacher/src/、apps/teacher/.env.example、package.json、tsconfig.json、index.html、Vite配置（如存在）。
3. packages/api-client、api-contracts、content-schema 的 src、package.json、tsconfig.json。
4. 根 package.json、pnpm-workspace.yaml、tsconfig.base.json；完整项目安装建议再提供 pnpm-lock.yaml。
5. 只读参考：Backend controller、services、OSS adapter、schema映射、catalog增量迁移、原始DDL及integration-test。
6. 八类原型JSON样例；M4A体积较大，本次ZIP不包含，音轨联调时单独提供原始文件。

### 完整代码改造另提供

- 整个 apps/backend 源码及配置、共享包、根锁文件与开发报告。
- 原始系统需求V3.3、数据库设计V3.3、音频契约修订说明。音频修订优先于旧单边界描述。
- fixtures/prototype-v2/public/audio/MethodoverEffort.m4a。
- 如需视觉还原，再提供当前页面截图及原型设计资料。

### 不应上传

任何真实 .env、数据库密码、OSS AccessKey、证书、node_modules、构建产物和学生隐私记录。提供 .env.example 即可。Backend环境由系统维护者配置，前端不需要数据库或OSS凭证。

## 9. 建议直接交给 AI 的任务说明

> 请阅读本交接文档和V1.0需求，核对现有接口后重构Teacher Studio。先列出页面、服务方法与API映射，以及需要新增的接口，不把计划功能标为已有。保持教案库和课程管理双入口，打开同一个独立Article编辑页。复用services和统一API Client；保留稳定ID、双边界、revision及受控发布。八资源尚缺的编辑保存接口请单独说明并实现后联调，不能只做本地保存。课程排序和移除只改变关联。先运行health、列表及详情只读测试，再经明确授权创建测试数据；发布和真实业务修改需确认对象。输出构建结果、真实API验证证据和未完成清单。教师教学工作台另行实施。

## 10. 交接验收

独立教案可创建/重开；同文关联多课程；移除关联不删文；筛选与计数来自RDS；刷新可恢复；revision冲突不覆盖；音频绑定当前文章；Reviewed/Published受后端状态控制；API失败可诊断；测试前后数据有明确范围。当前设计提案未全部实现，结构化八资源编辑、字典管理、正式登录及教学工作台不属于已完成能力。
