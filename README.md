<div align="center">

<img src="apps/app/public/icon.svg" alt="" width="72" height="72">

# CS2d.app

**Watch your CS2 demos in 2D, right in your browser.**<br>
Drop a demo and review the match round by round. No install, no account, no upload.

[**Open the app**](https://cs2d.app) ·
[Watch a Major final](https://cs2d.app/app/upload?replay=major-cologne-2026/final-mirage.cs2dv) ·
[Report a bug](https://github.com/zenojunior/cs2d/issues)

[![GitHub stars](https://img.shields.io/github/stars/zenojunior/cs2d?style=flat&color=f5a623)](https://github.com/zenojunior/cs2d)
![Runs 100% in your browser](https://img.shields.io/badge/runs-100%25%20in%20your%20browser-3b82c4)
![Rust and WebAssembly parser](https://img.shields.io/badge/parser-Rust%20%2B%20WebAssembly-b7410e)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-2ea44f)](#contributing)

<a href="https://cs2d.app/app/upload?replay=major-cologne-2026/final-mirage.cs2dv">
  <img src=".github/assets/replay.webp" alt="2D replay of FURIA executing onto the A site on Mirage, with smokes, shots, killfeed and player loadouts" width="100%">
</a>

<sub>Team Falcons vs FURIA, IEM Cologne Major 2026 final. Click to watch it in the app.</sub>

</div>

## Get started in 10 seconds

1. Open **[cs2d.app](https://cs2d.app)**.
2. Drop in your demo: `.dem`, `.gz`, `.zip`, `.zst` or `.bz2`.
3. Press play.

No demo at hand? [Pick a match from a Major](https://cs2d.app/tournaments).

> [!NOTE]
> **Your demo never leaves your computer.** It is parsed in your browser by a
> Rust/WebAssembly parser, and your library is stored on your device.

## More than a replay

<table>
  <tr>
    <td width="50%" valign="top">
      <img src=".github/assets/heatmap.webp" alt="Presence heatmap on Mirage">
      <br><b>Heatmaps</b><br>
      See where teams play and where utility lands, by side, team, player and round time.
    </td>
    <td width="50%" valign="top">
      <img src=".github/assets/utility.webp" alt="Every grenade trajectory of a match on Mirage">
      <br><b>Utility</b><br>
      Every grenade of the match. Click one to watch the throw, then copy its <code>setpos</code> and practice it.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src=".github/assets/economy.webp" alt="Round outcomes by buy type and starting money per round">
      <br><b>Economy</b><br>
      Who bought what each round, who dropped for whom, and which buys won rounds.
    </td>
    <td width="50%" valign="top">
      <img src=".github/assets/player-stats.webp" alt="Per-player performance table for both teams">
      <br><b>Duels and stats</b><br>
      K/D, ADR, opening duels and a player-versus-player matrix.
    </td>
  </tr>
</table>

### Made for reviewing with your team

- **Hear the comms.** Voice recorded in the demo plays in sync, with volume and mute per player.
- **Draw on the map.** Pause and sketch positions, arrows and grenades in coach mode.
- **Leave comments.** Pin a note to a moment, a player or an area.
- **Share it.** Export the match as a compact `.cs2dv` file, or save a play as a video clip.
- **Use it offline.** Install it as an app and keep reviewing without internet.

Available in English, Portuguese, Spanish, French, German, Russian, Polish, Turkish and Ukrainian.

### Experimental: 3D view

Press <kbd>V</kbd> during a replay to switch between the 2D radar and the map in 3D.

<img src=".github/assets/3d-view.webp" alt="The same replay in the 3D view of Mirage" width="100%">

<details>
<summary><b>Supported maps</b></summary>
<br>

Ancient, Anubis, Cache, Cobblestone, Dust II, Inferno, Mirage, Nuke, Overpass and
Vertigo. Nuke and Vertigo have separate upper and lower floors.

</details>

<details>
<summary><b>Keyboard shortcuts</b></summary>
<br>

| Key | Action |
| --- | --- |
| <kbd>Space</kbd> | Play / pause |
| <kbd>←</kbd> <kbd>→</kbd> | Back / forward 5 seconds |
| <kbd>V</kbd> | Switch between 2D and 3D |
| <kbd>Tab</kbd> (hold) | Scoreboard |

</details>

## Why I built this

I wanted a simple way to go over the comms of PUG matches with my friends. The
existing tools asked for too much first: install a database, start Docker, write
some config, all before watching a single round.

So I built the tool I wished existed: quick to open, good-looking and private. I
have played this game since I was a kid, and this is my way of giving something
back to the community.

If it helps you win a round, [a star](https://github.com/zenojunior/cs2d) helps
other players find it.

## Development

You need **Node.js 24+** and **pnpm**.

```bash
git clone https://github.com/zenojunior/cs2d.git
cd cs2d
pnpm install
pnpm dev          # http://localhost:5174
```

Use `pnpm build` for a production build and `pnpm type-check` to check types.

| Path | What it is |
| --- | --- |
| [`apps/app`](apps/app) | The web app: Vue 3, Vite, Tailwind CSS and three.js |
| [`apps/extension`](apps/extension) | The Chrome extension for Faceit |
| [`packages/parser`](packages/parser) | The demo parser: Rust compiled to WebAssembly |
| [`packages/replay-core`](packages/replay-core) | Replay types and the `.cs2dv` format, shared by the app and the extension |

The compiled parser is committed, so you only need Rust to change the parser itself.
For a tour of the viewer code, read [its README](apps/app/src/viewer/README.md).

## Contributing

Bug reports, ideas and pull requests are welcome. If a demo fails to open,
[open an issue](https://github.com/zenojunior/cs2d/issues) and say where the demo
came from (Matchmaking, Faceit, HLTV...).

## Credits

Built on [`source2-demo`](https://crates.io/crates/source2-demo) (demo parsing),
[cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons) (map radars),
[`@bokuweb/zstd-wasm`](https://github.com/bokuweb/zstd-wasm) and
[`fflate`](https://github.com/101arrowz/fflate) (decompression).

Also worth a look: [CS Demo Manager](https://github.com/akiver/cs-demo-manager), a
full-featured desktop app, and
[csgo-2d-demo-viewer](https://github.com/sparkoo/csgo-2d-demo-viewer), another
viewer that runs in the browser.
