# javdb-magnet-pipeline

从 javdb 片单或番号清单批量抓取磁力链接，自动跳过本机已有资源，输出可直接粘贴进迅雷的 txt 清单。

## 它能做什么

- 给一个 javdb 片单 URL（如 `https://javdb.com/lists/xxxxx?f=download`），自动翻页抓全部条目。
- 给一个番号清单文件（每行一个 FC2 编号），自动搜索并进详情页。
- 用迅雷 `TaskDb.dat` + 本地媒体目录（J/K/H/I 盘）做去重，**已有资源直接跳过**。
- 按 infohash 再去重，同一部片挑「字幕优先、体积最大」的磁链。
- 输出：
  - `output/magnets-<tag>.txt`：一行一条磁链，复制粘贴进迅雷批量新建任务。
  - `output/list-<tag>.csv`：番号/标题/大小/字幕/状态/磁链/详情页。

## 环境要求

- Node.js ≥ 22.5（用到 `node:sqlite`）
- 本机装有 Firefox，且已登录 javdb（脚本会读 Firefox 的 cookies）
- 本机装有迅雷（绿化版路径默认 `E:\Thunder\profiles\TaskDb.dat`）

## 快速开始

```bash
# 1. 抓一个片单
node --experimental-sqlite src/index.ts list "https://javdb.com/lists/meyyDY?f=download" meyyDY

# 2. 按番号清单抓
node --experimental-sqlite src/index.ts codes examples/codes.txt mylist

# 3. 只查本机有没有，不抓磁链
node --experimental-sqlite src/index.ts check 4866747 4855120 4851361
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `JAVDB_COOKIES` | 自动找 Firefox profile | Firefox `cookies.sqlite` 路径 |
| `THUNDER_DB` | `E:\Thunder\profiles\TaskDb.dat` | 迅雷任务库 |
| `LOCAL_DIRS` | `J:\_01_FC2PPV;K:\媒体\视频;K:\迅雷下载;H:\迅雷下载;I:\迅雷下载` | 本机媒体目录，分号分隔 |
| `OUT_DIR` | `./output` | 输出目录 |
| `DELAY_MS` | `7000` | 请求间隔毫秒，防风控 |

## 去重逻辑

1. **番号去重**：从 `TaskBase.Name` 和本地目录名里提取 `FC2-xxx`，已存在则跳过。
2. **infohash 去重**：从 `BtTask.InfoId` 读取迅雷已下载的 infohash，同一 hash 不再重复。
3. **最佳磁链**：同一片多条磁链时，优先选带「字幕」tag 的，其次选体积最大的。

## 注意事项

- 仅用于个人已购买/已收藏内容的本地备份管理。
- 请求间隔默认 7 秒，不要调太低，避免触发 javdb 风控。
- 如果 javdb 跳登录，说明 cookies 失效，重新在 Firefox 登录后再跑。

## License

MIT
