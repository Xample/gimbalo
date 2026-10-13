# Gimbalo

**Free player and editor for Xiaomi Mi Sphere Camera 4K 360° videos — right in your browser.**

Gimbalo reads the gyroscope data the camera stores in every video, levels the horizon live, lets
you frame the shot with keyframes, and exports a regular video, a stabilized 360° video or a
little planet. Your files never leave your computer: everything runs locally in the browser.

### 👉 [Open Gimbalo](https://xample.github.io/gimbalo/) — no install, no upload, free

Works in Chrome or Edge on a computer. Drop a `VID_…AA.MP4` file from your camera and go —
no camera at hand? Click **Try with a sample video**: a 10 s night clip
([download](public/samples/VID_20181027_191658AA_sample.MP4)) cut with its gyroscope track intact by
`scripts/make-sample.ts`.

[![Donate with PayPal](https://img.shields.io/badge/Donate-PayPal-0070ba?logo=paypal&logoColor=white)](https://www.paypal.com/donate?business=flavien.volken%40gmail.com&currency_code=CHF&item_name=Gimbalo)

<p align="center"><img src="docs/demo.gif" width="440" alt="Gyro-levelled Dubai rooftop at night, reframed with keyframes into a little planet"><br><sub>10 s of the sample clip, framed with 4 keys and exported by Gimbalo (<a href="docs/demo.mp4">MP4</a>)</sub></p>

![Gimbalo: little planet of a funfair, keyframe timeline and levelling settings](docs/screenshot.jpg)

## Why

The Xiaomi Mi Sphere (a.k.a. Mijia 360 Panoramic Camera, made by Madventure) records two fisheye
images plus the camera orientation for every frame. The official apps are no longer maintained,
and generic 360 editors ignore that orientation data. Gimbalo uses it.

## Features

- **Instant gyro reading** – the orientation track is read directly from the `moov/udta/madv/tlyd`
  box by hopping MP4 box headers: about 15 small reads, no scanning, even on a 2 GB file.
- **Live levelling** on the GPU (WebGL2): *Horizon* (level horizon, the view follows where you
  walk), *Full* (the world stays still) or *None*.
- **Three views** – virtual camera (from rectilinear to little planet), full equirectangular
  sphere, raw dual fisheye.
- **Keyframes** with *Smooth*, *Ease*, *Linear* or *Hold* transitions; click a transition on the
  timeline to change it.
- **Lens adjustment** for both hemispheres, and **auto-align**: it tunes lens B and the field of
  view so that both lenses agree along the seam (normalized cross-correlation over 5 frames).
- **Export** with WebCodecs (H.264, original audio kept): animated framing, levelled 360° with
  Spherical Video metadata (YouTube, VLC…), or square little planet. Written straight to disk in
  Chrome/Edge.
- 10 languages (follows your browser), undo/redo, projects saved in the browser or as JSON.

## How to use

1. Copy the videos from the camera's SD card (`VID_…AA.MP4`, the `AB` files are low-res previews).
2. Open Gimbalo in **Chrome or Edge** (desktop) and drop a video.
3. Drag the image, scroll to zoom, and press **K** to set a keyframe. Press **?** for shortcuts.
4. Click **Export**.

| Keys | Action |
| --- | --- |
| Space | Play / pause |
| ← → | Previous / next frame (Shift: 1 s) |
| W A S D (Z Q S D on AZERTY) | Look around |
| Q E | Roll |
| Wheel, R F | Zoom |
| K | Add / update a keyframe |
| 1 2 3 | View · Equirectangular · Raw fisheye |

## Development

```bash
npm install
npm run dev        # http://localhost:5190
npm test           # unit tests (Vitest)
npm run build      # static site in dist/, deployable anywhere
```

Code layout:

- `src/core` – pure TypeScript, fully unit-tested: MP4 boxes, Madv metadata, rotations, projections,
  dual-fisheye model, stabilization, keyframe interpolation, auto-alignment, spherical metadata.
- `src/render` – WebGL2 renderer; the shader mirrors `src/core/sphere`.
- `src/media` – decoding/encoding with [Mediabunny](https://mediabunny.dev) and WebCodecs.
- `src/ui` – React interface and its i18n.
- `scripts` – calibration tools (`score-imu.ts` finds the gyro axis convention by checking which
  one keeps a static scene still; `calibrate-imu.ts` renders contact sheets) and a Playwright smoke test.

## Français

Gimbalo est un lecteur et éditeur gratuit pour les vidéos 360° de la **Xiaomi Mi Sphere Camera 4K**.
Il redresse l’horizon grâce au gyroscope enregistré par la caméra, permet de cadrer avec des clés
animées et exporte en vidéo normale, en 360° stabilisée ou en petite planète, le tout dans le
navigateur, sans envoyer vos fichiers nulle part. **[Ouvrir Gimbalo](https://xample.github.io/gimbalo/)**

## Support

Gimbalo is free and open source. If it saved your Mi Sphere footage, you can
[buy me a coffee via PayPal](https://www.paypal.com/donate?business=flavien.volken%40gmail.com&currency_code=CHF&item_name=Gimbalo) ☕ — thank you!

## License

[MIT](LICENSE) © Flavien Volken
