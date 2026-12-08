# EAT Backend ECS 已部署接口清单

运行提交为 `76784b3c07c765ab635b665a7d61b64bd5c1e22d`。公网基址为 `https://ihotelcloud.cn/eat`，表中路径均相对于此基址。 本清单共 46 个方法与路径组合。

接口从该提交的 NestJS Controller 提取。教师管理接口、个人学习记录、下载教案包和综合训练调用需按各路由提供 `x-eat-auth-uid`。综合训练的两类题库写接口限定教师或管理员。

云字典路由及批量建词接口未随此提交部署。

## 探活与文章读取

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/health` | 服务探活 |
| GET | `/api/articles/:articleId/ast` | 读取已发布文章 AST |
| GET | `/api/articles/:articleId/package` | 获取已发布教案包和音轨下载信息 |

## 身份、课程、教案和学习记录

| 方法 | 路径 | 用途 |
|---|---|---|
| POST | `/api/auth/login` | 开发身份登录 |
| POST | `/api/auth/logout` | 登出响应 |
| GET | `/api/auth/me` | 当前用户信息 |
| GET | `/api/courses` | 课程列表 |
| GET | `/api/courses/:courseId/articles` | 课程文章列表 |
| GET | `/api/teacher/articles` | 教师教案列表 |
| GET | `/api/teacher/courses` | 教师课程列表 |
| POST | `/api/teacher/courses` | 创建课程 |
| POST | `/api/teacher/courses/:courseId/articles` | 建立课程与文章关联 |
| POST | `/api/teacher/articles/import` | 导入教案草稿 |
| PATCH | `/api/teacher/articles/:articleId/draft` | 保存草稿 |
| POST | `/api/teacher/articles/:articleId/submit-review` | 提交审核 |
| POST | `/api/teacher/articles/:articleId/return-draft` | 退回草稿 |
| POST | `/api/teacher/articles/:articleId/audio-timeline/import` | 导入音频时间轴 |
| POST | `/api/teacher/articles/:articleId/audio/upload` | 上传教案音轨 |
| POST | `/api/teacher/articles/:articleId/audio-jobs` | 创建音频处理任务 |
| POST | `/api/teacher/audio-jobs/:jobId/result` | 提交任务结果 |
| POST | `/api/teacher/articles/:articleId/publish` | 发布教案 |
| POST | `/api/teacher/articles/:articleId/correct-and-publish` | 受控勘误并发布 |
| GET | `/api/articles/:articleId/vocabulary` | 文章词汇清单 |
| POST | `/api/attempts` | 创建作答草稿 |
| PATCH | `/api/attempts/:submissionId` | 保存作答草稿 |
| POST | `/api/attempts/:submissionId/submit` | 提交作答 |
| GET | `/api/me/attempts` | 本人作答历史 |
| POST | `/api/me/vocabulary/reviews` | 提交复习 |
| GET | `/api/me/vocabulary/state` | 本人词汇复习状态 |

## 教案与课程目录管理

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/teacher/catalog/articles` | 教案目录筛选 |
| GET | `/api/teacher/catalog/articles/:id` | 教案详情 |
| POST | `/api/teacher/catalog/articles` | 创建教案 |
| PATCH | `/api/teacher/catalog/articles/:id/metadata` | 编辑教案元数据 |
| GET | `/api/teacher/catalog/courses/:id/articles` | 教师查看课程下关联文章 |
| PATCH | `/api/teacher/catalog/courses/:id` | 编辑课程 |
| DELETE | `/api/teacher/catalog/courses/:id/articles/:articleId` | 解除课程文章关联 |

## 综合训练

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/training/passages` | 完形题库列表 |
| GET | `/api/training/passages/:id` | 完形题目详情 |
| POST | `/api/training/passages` | 写入完形题库 |
| GET | `/api/training/single-choice` | 单项填空题库列表 |
| POST | `/api/training/single-choice` | 写入单项填空题库 |
| POST | `/api/training/attempts` | 记录专项作答 |
| GET | `/api/training/diagnosis` | 查询个人诊断 |
| GET | `/api/training/srs/due` | 查询专项待复习卡片 |
| POST | `/api/training/srs/:cardKey/review` | 提交专项错题复习结果 |
| POST | `/api/training/srs/:cardKey/defer` | 顺延专项复习 |
