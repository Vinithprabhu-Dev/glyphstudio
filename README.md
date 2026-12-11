# Glyph Studio

Live at https://glyphstudio-alpha.vercel.app

Turn any image into a Nothing-style glyph pattern: the picture is sampled into a grid and each cell lights up as an LED on a dark phone back. Black and white, downloadable as a PNG up to 4096 px.

Everything runs in the browser. No uploads, no backend.

## Run locally

Any static server works:

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

## Files

- `index.html` — page markup
- `styles.css` — styling
- `app.js` — sampling, dithering and canvas rendering
- `favicon.svg`, `og.png` — icons and share image

## Controls

- **Resolution** — grid size, 6 to 64 LEDs per side
- **Brightness / Contrast** — applied before sampling into LEDs
- **Zoom** — drag on the preview to reposition
- **Gap / Glow** — LED spacing and bloom
- **Shape** — circle, squircle, ring or full-bleed mask
- **LED** — square or round cells
- **Render** — smooth greyscale, dots (threshold), Bayer or Floyd–Steinberg dithering

Built by [Vinith](https://vinithprabhu.in).
