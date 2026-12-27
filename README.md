# The Penguin on the Night Shift

[![make.fun](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e?utm_source=github&utm_medium=readme&utm_campaign=u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e)
[![rank](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e/mohamad824/u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e-v6/rank.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e)
[![reward](https://make.fun/badge/u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e/mohamad824/u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e-v6/reward.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e?utm_source=github&utm_medium=readme&utm_campaign=u-nenkmaulana98-ops-one-image-the-penguin-on-the-1cee052e)

A chubby penguin works the night shift alone at a tiny lighthouse, red nightcap and scarf crooked with pride, holding an oversized lantern while the big striped lighthouse beams its warm light across the teal sea to two sleepy sailboats with droopy sails. Crescent moon, stars, and one very important lamp.

## How to run

Requires Node 22 or later. From this directory:

```sh
node main.ts
```

The program writes a single deterministic 1024x1024 PNG to `/output/entry.png` (mode 0644, under 1 MiB). It uses only Node built-ins (`node:fs`, `node:zlib`) and no network or external packages. Two runs produce byte-identical files.