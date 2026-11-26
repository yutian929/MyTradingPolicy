# 指数研究台 · MyTradingPolicy

基于 **AKShare + FastAPI + React + TypeScript + Lightweight Charts** 的指数分析界面。
收录 **中国市场27条指数**：此前选定的26条代表性指数，加上原有上证指数。仅提供指数，不收录基金或个股。
点击“市场概览 → 中国市场”后的指数名称，即可按宽基、行业、主题、风格、策略五大类选择，也可搜索名称、代码或策略。记忆上次选择，切换时重新加载日K；标题、行情、指标和CSV同步切换。

**标普中国A股大盘红利低波50**（价格指数 `SPCLLHCP`，全收益 `SPCLLHCT`）列为重点关注。价格指数通过 Yahoo Finance 接入最新行情，显示点位、涨跌幅、今开及当日高低点，并标注来源行情时间。当前未取得可用历史序列，因此不绘制 K 线或计算技术指标；不使用 ETF 行情代替。全收益代码仅供识别，本页面展示价格指数。

参考截图为上证 A 股指数（000002 / 同花顺 1A0002），本项目按“先做上证”的要求使用上证综合指数 000001；两者价格不同。

## 本地运行

需要 Python 3.10+、Node.js 20.19+。

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
./scripts/start.sh
```

打开 <http://127.0.0.1:8000>。启动脚本先构建前端，再通过 FastAPI 同源提供页面和 API。
若 Linux 提示 `ensurepip is not available`，安装对应版本的 `python3-venv` 后再创建虚拟环境。
当前工作目录的 `.venv` 和前端依赖已安装，可直接运行启动脚本。

开发模式：

```bash
./scripts/dev.sh
```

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

普通沪深/中证行情通过 AKShare 获取；标普指数最新行情使用 Yahoo Finance。没有随机行情、演示行情或截图数据填充。

- 日线首先尝试 AKShare 的东方财富接口，失败后使用腾讯接口；请求从 2015-01-01 开始。
- 分钟线首先尝试东方财富，失败后使用新浪接口；分钟历史长度取决于来源，新浪最多约 1970 根。
- 指数目录统一存放于 `shared/instruments.json`，前后端共用；接口只接受目录内品种，按市场前缀路由，避免指数与同代码个股混淆。
- 沪深行情代码走东方财富并按需回退腾讯／新浪；中证专用行情代码（`csi` 前缀）当前只使用东方财富日线，分钟周期禁用。行情源失败时显示错误或该指数自己的缓存。
- 标普价格指数单独映射 Yahoo `^SPCLLHCP`，校验返回代码、INDEX 类型及 CNY 币种；成交量和成交额未提供，显示空值。最新行情不冒充历史序列，`bars` 为空且不计算指标。免费来源可能限流，失败时保留本指数最近成功的缓存并提示。
- Python 依赖锁定 AKShare 1.18.88，同时对已更名的日线和东财分钟接口做名称兼容。
- 成交量统一为 **手（100 股）**，成交额为 **元**。旧版腾讯接口的 `amount` 实际是成交量（手），因此单独映射，成交额显示空值而非错误数据。
- 页面顶部始终保留最近一次日线响应的行情摘要；分钟图不会把上一根分钟收盘当作昨收。页面明确标注行情日期，刷新分钟图不会同步刷新顶部日线摘要。
- 行情为按需获取，不是交易所实时推送。获取时间不等于交易时间，当前交易日未完成的 K 线也可能发生变化。
- 周/月/季/年使用日线聚合：首开、最高、最低、末收、成交量与成交额累加，时间标记为实际最后交易日。当前未结束的周期照常展示。
- 指标在聚合完成之后，使用全部已获取历史计算，再由前端选择可见范围。
- BOLL(20,2)：20 周期 SMA ± 2 × 总体标准差（`ddof=0`），不足 20 根显示空值。
- EMA(5,10,20,50,200)：`alpha = 2/(N+1)`，以第一根收盘初始化（pandas `adjust=False`）。旧版保存的三条 EMA 参数会保留，并自动补上 50、200。
- MACD(12,26,9)：DIF = EMA12 − EMA26，DEA = EMA9(DIF)，柱值 = 2 × (DIF − DEA)。
- 与其他终端的历史起点、初始化算法、数据源不同，指标可能存在小幅差异；本项目没有声称与同花顺数值逐点一致。

缓存位于 `.cache/market/`（不提交 Git），日线有效期 5 分钟、分钟线 1 分钟。手动刷新绕过有效期。
缓存和请求锁按指数、周期分别隔离。每个来源通过独立进程执行，最多等待 25 秒；来源均失败时返回最近一次成功数据并标注缓存。
没有缓存时返回 503，页面显示重试提示。可用 `MARKET_CACHE_DIR` 指定缓存目录。

## API

- `GET /api/health`：服务健康状态。
- `GET /api/instruments`：中国市场指数目录及行情可用性。
- `GET /api/market/{symbol}?period=day`（例如 `sh000001`、`sz399986`、`csiH30269`）：行情、指标、日线/分钟原始频率摘要和来源信息。
- `period`：`day / week / month / quarter / year / 5 / 15 / 30 / 60`。
- `spcllhcp` 当前只接受默认 `period=day`，返回 `meta.data_kind=snapshot`、`quote` 和空 `bars`；其他周期返回 422。
- `refresh=true`：刷新来源数据。
- 指标参数：`boll_period / boll_std / ema1 / ema2 / ema3 / ema4 / ema5 / macd_fast / macd_slow / macd_signal`。
- 交互式接口文档：<http://127.0.0.1:8000/docs>。

## 验证

```bash
.venv/bin/python -m pytest backend/tests -q
npm run build
```

测试覆盖 BOLL 预热与总体标准差、EMA/MACD 递推、双倍 MACD 柱、周期聚合、缺失成交额、单位转换、API 参数校验与缓存降级。
UI 验证包括周期切换、指标开关与恢复默认、参数弹窗、窄屏渲染。

## 代码结构

```text
backend/
  main.py          FastAPI 路由与静态页面托管
  fetch.py         AKShare 数据源适配及标准化（独立进程）
  yahoo.py         标普价格指数最新行情与身份校验
  market.py        超时、来源切换、磁盘缓存与并发合并
  indicators.py    周期聚合与指标计算
  tests/           数值、数据口径、API 与缓存测试
frontend/src/
  main.tsx         行情页面与请求状态
  Chart.tsx        联动多面板图表
  Indicators.tsx   指标选择与参数编辑
  types.ts         类型、默认值与格式化
  style.css        布局与响应式样式
scripts/           开发和生产启动入口
```

## 参考与归属

- 布局参考：[同花顺指数页面](https://stockpage.10jqka.com.cn/1A0002/)及用户提供截图。
- 行情接口：[AKShare 官方指数文档](https://akshare.akfamily.xyz/data/index/index.html)。
- 图表：[Lightweight Charts 多面板文档](https://tradingview.github.io/lightweight-charts/examples/panes/multiple-panes)。
- Lightweight Charts 使用 Apache-2.0 许可，TradingView 署名与链接见页面底部的「开源声明」。
