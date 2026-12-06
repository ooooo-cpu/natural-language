# 行情簿 · A 股场外信息

输入股票代码、公司简称或主题关键词，页面会查询财经新闻、公司公告和券商研报，按发布时间排列。标题链接可回到发布页，展开每条记录即可对照原始节选与清洗后的文本。原有模拟行情位于页面底部。

## 运行

需要 Node.js 20.19 或更新版本。在项目根目录运行：

~~~sh
npm ci
npm start
~~~

打开 http://localhost:3000 。使用 npm test 运行离线回归测试，使用 npm run build 构建原项目的 Worker 入口。完整采集服务运行于 Node，Worker 入口仅支持原有行情 API。

## 采集与存储

- 新闻来自东方财富财经新闻搜索，保留原媒体名称、原始搜索摘要和文章链接。
- 公告使用东方财富公司公告列表与公告内容接口，采集公告首页文本节选。主题检索限 A 股代码段。
- 研报使用东方财富研报中心列表与券商报告详情页，采集报告正文节选。详情不可用时明确标记为列表摘要或仅标题。
- 股票代码和公司简称通过证券搜索匹配。其他关键词直接查询各来源。每个来源每次最多取 5 条。清洗解析 HTML、解码实体、规范化全角字符并合并空白。按链接以及同类、同发布方、同日的清洗标题去重。
- 原始和清洗字段、发布方、发布时间、源链接及抓取时间结构化存储。每个查询保留最近 150 条。成功查询缓存 10 分钟，部分失败 1 分钟后可重试；失败来源保留上次归档，页面显示本次各来源状态。
- 默认原子写入 data/ 下的 JSON 文件。设置 DATABASE_URL 后写入 PostgreSQL，首次使用自动建表。DATA_DIR 可更改文件路径。免费 Render Web Service 本地文件会随着重新部署或休眠丢失，需连接数据库才能跨实例保留新增记录。
- 已归档的贵州茅台样本见 [结构化 JSON](examples/600519.json)。[新闻](examples/600519-news.png)、[公告](examples/600519-notice.png) 和 [研报](examples/600519-research.png) 截图均来自真实采集页面。上游不可用时，该股票可展示这份带采集时间的归档。

## API 和部署

GET /api/feed?q=600519 返回查询词、解析出的股票、各来源状态、本次检查时间和去重后的 items。可将 q 换成公司名称或主题词。时间字段 publishedAt 使用来源的北京时间；fetchedAt 和 checkedAt 为 UTC ISO 时间戳。GET /api/health 返回存储模式与服务版本。原有 GET /api/quote?symbol=AAPL 仍可使用。

原 Render 服务为 https://stock-lookup-8kqa.onrender.com 。Node Web Service 的构建命令是 npm run build（prebuild 自动安装锁定依赖），启动命令为 npm start。render.yaml 提供 Web Service 和免费 PostgreSQL 的 Blueprint 配置。独立创建的已有服务需要在 Render 中绑定连接串或同步 Blueprint 才能使用数据库；免费数据库受 Render 免费实例期限限制。

