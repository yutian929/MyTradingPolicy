# 指数研究台 · MyTradingPolicy

基于 **AKShare + FastAPI + React + TypeScript + Lightweight Charts** 的指数分析界面。
收录 **中国市场40条、美国市场6条，共46条指数**。仅提供指数，不收录基金或个股。
在“市场概览”中切换中国／美国市场，再点击指数名称按分类选择或搜索。市场之间切换会保留本次使用中各自最近选择的指数；页面刷新恢复上次观察品种。切换指数时重新加载日K，标题、行情、指标和CSV同步切换。

本次补充深证成指、创业板指、科创50、北证50、上证50、科创100、深证100、创业板50，以及中证半导体产业、中证申万有色金属、中证煤炭、中证军工、中证全指电力公用事业。北证50、半导体和电力指数暂不开放分钟线，日线可聚合为周、月、季、年K线。

美国市场包括标普500（`^GSPC`）、道琼斯工业平均指数（`^DJI`）、纳斯达克综合指数（`^IXIC`）、纳斯达克100（`^NDX`）、罗素2000（`^RUT`）和费城半导体指数（`^SOX`）。所列代码为 Yahoo 行情代码。支持日、周、月、季、年K线及技术指标，暂不开放分钟线。

**标普中国A股大盘红利低波50**（价格指数 `SPCLLHCP`，全收益 `SPCLLHCT`）已收录在策略指数中。价格指数通过 Yahoo Finance 接入最新行情，显示点位、涨跌幅、今开及当日高低点，并标注来源行情时间。当前未取得可用历史序列，因此不绘制 K 线或计算技术指标；不使用 ETF 行情代替。全收益代码仅供识别，本页面展示价格指数。

参考截图为上证 A 股指数（000002 / 同花顺 1A0002），本项目按“先做上证”的要求使用上证综合指数 000001；两者价格不同。

## 本地运行

在项目根目录选择当前系统的入口。

| 系统 | 启动方式 |
| --- | --- |
| Windows 10/11 | 双击 `start.cmd` |
| macOS | 双击 `start.command` |
| Linux | 在终端运行 `bash start.sh` |

启动器会显示系统信息并检查依赖。首次使用或需要补装时，会列出安装提示；输入 `y` 并回车后才下载，直接回车取消。启动器可自行准备 uv、Python 3.12、项目专用的 Node.js/npm 和前后端依赖。首次安装需要联网。后续启动会复用本地环境并重新构建前端，以包含刚拉取的代码。

启动成功后会打开 <http://127.0.0.1:8000>。无图形桌面的 Linux 会打印地址。保留启动窗口，按 Ctrl+C 停止服务。

### 开发模式

开发与普通启动共用 `.cache/launcher/runtime` 中的运行环境，依赖检查和安装确认流程相同。

```bash
# macOS / Linux
bash start.sh --dev
```

```bat
:: Windows
start.cmd --dev
```

原有 `scripts/start.sh` 和 `scripts/dev.sh` 继续作为兼容入口，分别转到普通启动和开发模式。

前端 <http://127.0.0.1:5173>，后端 <http://127.0.0.1:8000>；Vite 将 `/api` 代理到后端。
两个启动方式使用相同的 8000 端口，切换前请停止原服务。Ctrl+C 停止开发服务。

## 已实现

- 白底专业行情布局、红涨绿跌、所选指数行情摘要。
- 默认 BOLL、EMA、VOL、MACD；指标选择、搜索、参数修改、恢复默认，本地记忆设置。
- 日 / 周 / 月 / 季 / 年 K 线；5 / 15 / 30 / 60 分钟 K 线。
- 主图、成交量、MACD 共享时间轴和十字光标，支持缩放、拖动、显示根数、重置视图、全屏。
- 导出当前周期完整行情和指标 CSV。
- 手动刷新、数据来源与获取时间、断网缓存提示、错误重试。
- 窄屏适配。

## 数据与指标口径

普通沪深/北交所/中证行情通过 AKShare 获取；美国指数历史行情和中国标普红利低波指数最新行情使用 Yahoo Finance。没有随机行情、演示行情或截图数据填充。

- 日线首先尝试 AKShare 的东方财富接口，失败后使用腾讯接口；请求从 2015-01-01 开始。
- 分钟线首先尝试东方财富，失败后使用新浪接口；分钟历史长度取决于来源，新浪最多约 1970 根。
- 指数目录统一存放于 `shared/instruments.json`，前后端共用；接口只接受目录内品种，按市场前缀路由，避免指数与同代码个股混淆。
- 沪深行情代码走东方财富并按需回退腾讯／新浪；中证专用行情代码（`csi` 前缀）和北交所指数（`bj` 前缀）当前只使用东方财富日线，分钟周期禁用。行情源失败时显示错误或该指数自己的缓存。
- 标普价格指数单独映射 Yahoo `^SPCLLHCP`，校验返回代码、INDEX 类型及 CNY 币种；成交量和成交额未提供，显示空值。最新行情不冒充历史序列，`bars` 为空且不计算指标。免费来源可能限流，失败时保留本指数最近成功的缓存并提示。
- 美国指数向 Yahoo 请求最近十年的日线，校验代码、INDEX 类型、USD 币种和美东时区。按 `America/New_York` 转换交易日期（自动处理夏令时）；涨跌基于相邻日线收盘，不使用十年窗口起点计算日涨跌。数据来源可能延迟或限流。
- Python 依赖锁定 AKShare 1.18.88，同时对已更名的日线和东财分钟接口做名称兼容。
- 中国市场成交量为 **手（100 股）**，成交额为 **元**。旧版腾讯接口的 `amount` 实际是成交量（手），因此单独映射，成交额显示空值而非错误数据。美国市场保留 Yahoo 来源成交量的股数口径，这不是指数本身的交易量；来源为零或缺失时按未知处理，成交额不提供。整段无成交量时隐藏 VOL 面板，聚合不会将缺失量变成零。
- 页面顶部始终保留最近一次日线响应的行情摘要；分钟图不会把上一根分钟收盘当作昨收。页面明确标注行情日期，刷新分钟图不会同步刷新顶部日线摘要。
- 行情为按需获取，不是交易所实时推送。获取时间不等于交易时间，当前交易日未完成的 K 线也可能发生变化。
- 周/月/季/年使用日线聚合：首开、最高、最低、末收、成交量与成交额累加，时间标记为实际最后交易日。当前未结束的周期照常展示。
- 指标在聚合完成之后，使用全部已获取历史计算，再由前端选择可见范围。
- BOLL(20,2)：20 周期 SMA ± 2 × 总体标准差（`ddof=0`），不足 20 根显示空值。
- EMA(5,10,20,50,200)：`alpha = 2/(N+1)`，以第一根收盘初始化（pandas `adjust=False`）。旧版保存的三条 EMA 参数会保留，并自动补上 50、200。
- MACD(12,26,9)：DIF = EMA12 − EMA26，DEA = EMA9(DIF)，柱值 = 2 × (DIF − DEA)。
- 与其他终端的历史起点、初始化算法、数据源不同，指标可能存在小幅差异；本项目没有声称与同花顺数值逐点一致。

缓存位于 `.cache/market/`（不提交 Git），日线有效期 5 分钟、分时数据 15 秒、其他分钟线 1 分钟。分时图在 A 股交易时段且页面可见时每 15 秒自动刷新，手动刷新绕过有效期。
缓存刷新使用增量合并：首次获取完整历史，后续仅请求最新时间前 10 天至当前的重叠窗口，按时间戳以新数据覆盖并原子写回。前端最多保留 30 组“指数 + 周期 + 指标参数”内存缓存，切换时先立即显示，过期后再后台更新。
缓存和请求锁按指数、周期分别隔离。每个来源通过独立进程执行，最多等待 25 秒；来源均失败时返回最近一次成功数据并标注缓存。
没有缓存时返回 503，页面显示重试提示。可用 `MARKET_CACHE_DIR` 指定缓存目录。

## API

- `GET /api/health`：服务健康状态。
- `GET /api/instruments`：中国和美国市场指数目录及行情可用性。
- `GET /api/market/{symbol}?period=day`（例如 `sh000001`、`sz399986`、`csiH30269`）：行情、指标、日线/分钟原始频率摘要和来源信息。
- `period`：`day / week / month / quarter / year / 1 / 5 / 15 / 30 / 60`；`1` 为当日分时。
- `spcllhcp` 当前只接受默认 `period=day`，返回 `meta.data_kind=snapshot`、`quote` 和空 `bars`；其他周期返回 422。
- 美国指数 API 符号：`usgspc / usdji / usixic / usndx / usrut / ussox`；分钟周期返回 422。响应包含来源成交量单位及美东时区，缓存与中国市场分开。
- `refresh=true`：刷新来源数据。
- 指标参数：`boll_period / boll_std / ema1 / ema2 / ema3 / ema4 / ema5 / macd_fast / macd_slow / macd_signal`。
- 交互式接口文档：<http://127.0.0.1:8000/docs>。

## 验证

```bash
.cache/launcher/runtime/bin/python -m pytest backend/tests -q
PATH="$PWD/.cache/launcher/runtime/bin:$PATH" npm run build
```

测试覆盖 BOLL 预热与总体标准差、EMA/MACD 递推、双倍 MACD 柱、周期聚合、缺失成交额、单位转换、API 参数校验与缓存降级。
UI 验证包括周期切换、指标开关与恢复默认、参数弹窗、窄屏渲染。

## 代码结构

```text
backend/
  main.py          FastAPI 路由与静态页面托管
  fetch.py         AKShare 数据源适配及标准化（独立进程）
  yahoo.py         美国指数日线、中国标普红利低波最新行情与身份校验
  market.py        超时、来源切换、磁盘缓存与并发合并
  indicators.py    周期聚合与指标计算
  tests/           数值、数据口径、API 与缓存测试
frontend/src/
  main.tsx         React 挂载入口
  App.tsx          页面布局、交互与请求状态
  useMarket.ts     行情状态、切换、刷新与请求生命周期
  api.ts           行情请求参数与响应处理
  QuotePanel.tsx   指数报价摘要
  IndexSelector.tsx 指数选择与搜索
  instruments.ts  共享指数目录的类型与导出
  settings.ts      本地指标设置读取与旧版迁移
  exportCSV.ts     行情与指标 CSV 导出
  Chart.tsx        联动多面板图表
  Indicators.tsx   指标选择与参数编辑
  types.ts         类型、默认值与格式化
  style.css        样式导入入口
  styles/          基础、布局、报价、图表、选择器、指标弹窗和响应式样式
shared/
  instruments.json 前后端共用的指数目录
scripts/
  launch.py        环境检查、前端构建与服务启动
  start-windows.ps1 Windows 环境引导
  start.sh         普通启动的兼容入口
  dev.sh           开发模式的兼容入口
start.sh           Linux / macOS 一键入口
start.command      macOS 双击入口
start.cmd          Windows 双击入口
```

## 参考与归属

- 布局参考：[同花顺指数页面](https://stockpage.10jqka.com.cn/1A0002/)及用户提供截图。
- 行情接口：[AKShare 官方指数文档](https://akshare.akfamily.xyz/data/index/index.html)。
- 图表：[Lightweight Charts 多面板文档](https://tradingview.github.io/lightweight-charts/examples/panes/multiple-panes)。
- Lightweight Charts 使用 Apache-2.0 许可，TradingView 署名与链接见页面底部的「开源声明」。
