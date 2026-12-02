# 指数股息率覆盖实测

实测日期：2026-12-02（北京时间）。当前46个指数的默认来源全部返回有效数据。

- 43个直接股息率序列：40个韭圈历史序列、3个中证官方近期序列。
- 2个明确标注的近365日分红点数收益率推算序列：标普中国红利低波50、纳斯达克综合指数。与当前成分股标准股息率不同。
- 1个月度披露来源：罗素2000，目前只有1个官方历史点，不代表连续日度覆盖。
- 另有32个指数可选中证官方D/P2；纳斯达克综合指数可选停更于2024-04-09的韭圈历史；标普红利低波可选管理人披露的约值。来源独立，不拼接。

以下条数仅统计默认来源的有效值。起止日期不保证区间内无缺口；绘图最多显示与价格K线重叠的近10年数据。接口以后可能延迟、修订或失效，以页面状态和日期为准。

| 指数 | 系统代码 | 默认来源 | 有效记录数 | 首日 | 末日 |
| --- | --- | --- | ---: | --- | --- |
| 上证指数 | `sh000001` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000001.SH) | 2428 | 2016-12-02 | 2026-12-02 |
| 沪深300 | `sh000300` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000300.SH) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证500 | `sh000905` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000905.SH) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证1000 | `sh000852` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000852.SH) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证2000 | `csi932000` | [韭圈（直接值）](https://www.jiucaishuo.com/index/932000.CSI) | 800 | 2023-08-11 | 2026-12-02 |
| 中证A500 | `sh000510` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000510.SH) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证全指 | `sh000985` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000985.CSI) | 2428 | 2016-12-02 | 2026-12-02 |
| 深证成指 | `sz399001` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399001.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 创业板指 | `sz399006` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399006.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 科创50 | `sh000688` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000688.SH) | 1596 | 2020-05-07 | 2026-12-02 |
| 北证50 | `bj899050` | [韭圈（直接值）](https://www.jiucaishuo.com/index/899050.BJ) | 1114 | 2022-04-29 | 2026-12-02 |
| 上证50 | `sh000016` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000016.SH) | 2428 | 2016-12-02 | 2026-12-02 |
| 科创100 | `sh000698` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000698.SH) | 805 | 2023-08-07 | 2026-12-02 |
| 深证100 | `sz399330` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399330.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 创业板50 | `sz399673` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399673.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证银行 | `sz399986` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399986.SZ) | 2427 | 2016-12-02 | 2026-12-02 |
| 中证全指证券公司 | `sz399975` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399975.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证医药卫生 | `sh000933` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000933.SH) | 2427 | 2016-12-02 | 2026-12-02 |
| 中证主要消费 | `sh000932` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000932.SH) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证半导体产业 | `csi931865` | [韭圈（直接值）](https://www.jiucaishuo.com/index/931865.CSI) | 1869 | 2019-03-20 | 2026-12-02 |
| 中证申万有色金属 | `sh000819` | [中证官方（直接值）](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/indicator/000819indicator.xls) | 20 | 2026-11-05 | 2026-12-02 |
| 中证煤炭 | `sz399998` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399998.SZ) | 2427 | 2016-12-02 | 2026-12-02 |
| 中证军工 | `sz399967` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399967.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证全指电力公用事业 | `csiH30199` | [韭圈（直接值）](https://www.jiucaishuo.com/index/h30199.CSI) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证人工智能主题 | `csi930713` | [韭圈（直接值）](https://www.jiucaishuo.com/index/930713.CSI) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证新能源 | `sz399808` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399808.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证国有企业改革 | `sz399974` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399974.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 沪深300成长 | `sh000918` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000918.CSI) | 2428 | 2016-12-02 | 2026-12-02 |
| 沪深300价值 | `sh000919` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000919.CSI) | 2428 | 2016-12-02 | 2026-12-02 |
| 国证成长 | `sz399370` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399370.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 国证价值 | `sz399371` | [韭圈（直接值）](https://www.jiucaishuo.com/index/399371.SZ) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证红利 | `sh000922` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000922.CSI) | 2427 | 2016-12-02 | 2026-12-02 |
| 中证红利低波动 | `csiH30269` | [韭圈（直接值）](https://www.jiucaishuo.com/index/h30269.CSI) | 2428 | 2016-12-02 | 2026-12-02 |
| 中证红利低波动100 | `csi930955` | [韭圈（直接值）](https://www.jiucaishuo.com/index/930955.CSI) | 2312 | 2017-05-26 | 2026-12-02 |
| 中证全指红利质量 | `csi932315` | [韭圈（直接值）](https://www.jiucaishuo.com/index/932315.CSI) | 413 | 2025-03-21 | 2026-12-01 |
| 中证800行业中性低波动 | `csi930847` | [中证官方（直接值）](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/indicator/930847indicator.xls) | 20 | 2026-11-05 | 2026-12-02 |
| 沪深300质量成长 | `csi931155` | [中证官方（直接值）](https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/indicator/931155indicator.xls) | 20 | 2026-11-05 | 2026-12-02 |
| 国证自由现金流 | `sz980092` | [韭圈（直接值）](https://www.jiucaishuo.com/index/980092.CNI) | 548 | 2024-08-23 | 2026-12-02 |
| 中证锐联基本面50 | `sh000925` | [韭圈（直接值）](https://www.jiucaishuo.com/index/000925.CSI) | 2428 | 2016-12-02 | 2026-12-02 |
| 标普中国A股大盘红利低波50 | `spcllhcp` | [FT（推算）](https://markets.ft.com/data/indices/tearsheet/summary?s=SPCLLHCT:IOM) | 1393 | 2021-05-14 | 2026-12-02 |
| 标普500 | `usgspc` | [韭圈（直接值）](https://www.jiucaishuo.com/index/SPX.GI) | 2515 | 2016-12-02 | 2026-12-01 |
| 道琼斯工业平均指数 | `usdji` | [韭圈（直接值）](https://www.jiucaishuo.com/index/DJI.GI) | 2535 | 2016-12-02 | 2026-12-01 |
| 纳斯达克综合指数 | `usixic` | [Nasdaq/FRED（推算）](https://fred.stlouisfed.org/series/NASDAQXCMP) | 2492 | 2016-01-04 | 2026-12-01 |
| 纳斯达克100 | `usndx` | [韭圈（直接值）](https://www.jiucaishuo.com/index/NDX.GI) | 2524 | 2016-12-02 | 2026-12-01 |
| 罗素2000 | `usrut` | [富时罗素（月度点）](https://research.ftserussell.com/Analytics/FactSheets/Home/DownloadSingleIssue?isManual=True&issueName=US2000USD) | 1 | 2026-10-31 | 2026-10-31 |
| 费城半导体指数 | `ussox` | [韭圈（直接值）](https://www.jiucaishuo.com/index/SOX.GI) | 2156 | 2018-05-25 | 2026-12-01 |

接入方法、计算公式、缓存与日期对齐规则见[README](../README.md#股息率副图)。
