# 行情簿 · A 股行情与场外信息

输入六位 A 股代码或公司简称查询行情和场外资讯。主题关键词只查询新闻、公司公告与券商研报。页面底部提供独立标识的美股模拟演示。

## 行情与指标

- `GET /api/quote?symbol=600519&period=day` 返回不复权日 K、日内报价概览和指标。周期 `5m` 返回 5 分钟 K 线，`1m` 返回最近交易日的分钟走势。日线和 5 分钟最多各 360 根。行情源为东方财富和腾讯财经，图表与最新报价分别标注来源，成交量统一为手。
- 使用底部滑块调整范围，或按住 Ctrl 滚轮缩放。十字光标联动价格、成交量和 MACD。交易时段每 30 秒自动刷新可见页面，接口缓存 15 秒，行情可能延迟。上游连接失败时会明确提示使用 24 小时内的旧缓存或查询失败。
- 后端按收盘价计算 MA5、MA10 和 BOLL（20 周期简单均线，上下轨为正负两倍总体标准差）。窗口未满时返回 null。MACD 的 DIF 为 EMA12 减 EMA26，DEA 为 DIF 的 EMA9，柱值为 2 × (DIF − DEA)。快慢 EMA 以首根收盘价初始化。分钟指标以相应周期的柱为单位。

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

