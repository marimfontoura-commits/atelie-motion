# Testes do Ateliê Motion

Rodam no Chromium com Playwright (Python), contra o site servido em `http://localhost:8766/`:

```bash
cd dist && python3 -m http.server 8766 &
cd ../tests
python3 parity.py --gif   # prévia × SVG animado, SVG parado, MP4 e GIF, quadro a quadro
python3 edge.py           # GIF transparente, canvas ímpar, sem loop, WebP, projeto antigo
python3 smoke.py          # camadas, desfazer/refazer, renomear, reordenar, salvar/abrir, autosave
```

Precisa de `ffmpeg` (frames do MP4), `rsvg-convert` (SVG parado fora do navegador), Pillow e numpy.
`parity.py` imprime, para cada formato, a porcentagem de pixels com diferença forte em relação à prévia; abaixo de ~1% são só bordas suavizadas.
