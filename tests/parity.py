"""Compara a prévia do editor com cada exportação nos mesmos instantes.

Uso: python3 parity.py [--gif]
Cria uma cena com casos difíceis (PNG movido/escalado/girado pelo canvas, JPEG com
orientação EXIF, SVG com proporção diferente do viewBox, SVG em pt, SVG com <style>,
JPEG com extensão .png, PNG maior que o canvas, canvas redimensionado depois da edição).
"""
import asyncio, io, json, re, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

D = Path(__file__).parent
OUT = D / 'out'
OUT.mkdir(exist_ok=True)
URL = 'http://localhost:8766/'
TIMES = [0.2, 0.4, 0.8, 1.4, 2.0, 2.8, 3.6]
WANT_GIF = '--gif' in sys.argv


def load(data):
    return np.asarray(Image.open(io.BytesIO(data) if isinstance(data, bytes) else data).convert('RGB')).astype(np.int16)


def compare(a, b):
    if a.shape != b.shape:
        return {'shape': f'{a.shape[1]}x{a.shape[0]} vs {b.shape[1]}x{b.shape[0]}', 'bad': 100.0}
    diff = np.abs(a - b).max(axis=2)
    return {'mean': round(float(diff.mean()), 2), 'bad': round(float((diff > 60).mean() * 100), 2)}


async def main():
    report = {}
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        ctx = await browser.new_context(viewport={'width': 1800, 'height': 1300}, accept_downloads=True, device_scale_factor=1)
        page = await ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        await page.goto(URL)
        await page.wait_for_timeout(400)
        if await page.eval_on_selector('#welcome', 'e => e.open'):
            await page.click('#welcome .primary')
        await page.set_input_files('#file', [str(D / f) for f in ['a.png', 'photo.jpg', 'wide.svg', 'pt.svg', 'styled.svg', 'fake.png', 'big.png']])
        await page.wait_for_timeout(1200)

        # tamanho inicial do canvas pelo modal
        await page.click('#canvasBtn')
        await page.fill('#cw', '600'); await page.fill('#ch', '400')
        await page.click('#canvasForm button[type=submit]')

        info = await page.evaluate('''() => state.layers.map(l => { const a = assets.get(l.assetId); return [l.name, a.width, a.height, l.scale, !!a.vector]; })''')
        report['imported'] = info

        # edições: como o painel faz (mutate) ...
        await page.evaluate('''() => {
          const by = n => state.layers.find(l => l.name === n);
          mutate(() => {
            const a = by('a'); a.x += 80; a.y -= 30; a.rotation = 12;
            const ph = by('photo'); ph.x = 120; ph.y = 300; ph.rotation = 20; ph.scale = .8; ph.start = .5;
            const w = by('wide'); w.x = 480; w.y = 90;
            const t = by('pt'); t.x = 470; t.y = 320; t.scale = 2;
            const s = by('styled'); s.x = 90; s.y = 80;
            const f = by('fake'); f.x = 300; f.y = 340; f.opacity = .7;
            const b = by('big'); b.x = 300; b.y = 200; b.opacity = .35;
            a.stages.in.effects.push({effect: 'zoomIn', intensity: 100}, {effect: 'fadeIn', intensity: 100});
            a.stages.loop.effects.push({effect: 'rock', intensity: 150});
            a.stages.out.effects.push({effect: 'slideOut', intensity: 100, direction: 'right'});
            ph.stages.loop.effects.push({effect: 'float', intensity: 100}); ph.stages.loop.repeat = 2;
            w.stages.in.effects.push({effect: 'popIn', intensity: 100});
            t.stages.loop.effects.push({effect: 'spin', intensity: 100, rotation: 'ccw'});
            state.canvas.background = '#ffffff';
          });
        }''')
        # ... e pelo canvas: arrasta a alça de escala da camada "a"
        await page.evaluate("select(state.layers.find(l => l.name === 'a').id)")
        await page.click('[data-zoom="1"]')
        h = await page.locator('.h-scale').bounding_box()
        await page.mouse.move(h['x'] + 6, h['y'] + 6); await page.mouse.down()
        await page.mouse.move(h['x'] + 40, h['y'] + 30, steps=6); await page.mouse.up()
        # canvas redimensionado depois da edição
        await page.click('#canvasBtn')
        await page.fill('#cw', '640'); await page.fill('#ch', '480')
        await page.click('#canvasForm button[type=submit]')
        await page.evaluate('select(null)')
        report['layers'] = await page.evaluate('''() => state.layers.map(l => [l.name, l.x, l.y, l.scale, l.rotation])''')
        W, H = await page.evaluate('[state.canvas.width, state.canvas.height]')
        dur = await page.evaluate('compDuration()')
        report['canvas'] = [W, H, dur]
        times = [t for t in TIMES if t < dur - .1] + [round(int((dur - .05) * 5) / 5, 2)]

        async def canvas_shot():
            box = await page.locator('#canvas').bounding_box()
            return load(await page.screenshot(clip={'x': round(box['x']), 'y': round(box['y']), 'width': W, 'height': H}))

        async def preview_at(t):
            await page.evaluate(f'pause(); seek({t})')
            return await canvas_shot()

        previews = {t: await preview_at(t) for t in times}
        for t, img in previews.items():
            Image.fromarray(img.astype(np.uint8)).save(OUT / f'preview-{t}.png')

        async def export(item, name):
            await page.click('#export')
            async with page.expect_download(timeout=120000) as dl:
                await page.click(item)
            d = await dl.value
            path = OUT / name
            await d.save_as(path)
            return path

        svg_path = await export('#exportSvg', 'scene.svg')
        mp4_path = await export('#exportMp4', 'scene.mp4')
        gif_path = await export('#exportGif', 'scene.gif') if WANT_GIF else None

        # SVG animado no navegador
        sp = await ctx.new_page()
        await sp.set_viewport_size({'width': W, 'height': H})
        await sp.goto(svg_path.as_uri())
        res = {}
        for t in times:
            await sp.evaluate(f'document.documentElement.pauseAnimations(); document.documentElement.setCurrentTime({t})')
            await sp.wait_for_timeout(60)
            shot = load(await sp.screenshot(clip={'x': 0, 'y': 0, 'width': W, 'height': H}))
            Image.fromarray(shot.astype(np.uint8)).save(OUT / f'svg-{t}.png')
            res[t] = compare(previews[t], shot)
        report['svg'] = res

        # Player de SVG do Figma: compõe toda animação com o transform fixo do elemento
        figma = re.sub(r'<animateTransform (?![^>]*additive=)', '<animateTransform additive="sum" ', svg_path.read_text())
        (OUT / 'figma-sim.svg').write_text(figma)
        await sp.goto((OUT / 'figma-sim.svg').as_uri())
        await sp.evaluate((D / 'figma_pivot.js').read_text())
        res = {}
        for t in times:
            await sp.evaluate(f'document.documentElement.pauseAnimations(); document.documentElement.setCurrentTime({t})')
            await sp.wait_for_timeout(60)
            res[t] = compare(previews[t], load(await sp.screenshot(clip={'x': 0, 'y': 0, 'width': W, 'height': H})))
        report['figma_player'] = res

        # MP4
        res = {}
        for t in times:
            n = round(t * 30)
            frame = OUT / f'mp4-{t}.png'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(mp4_path), '-vf', f'select=eq(n\\,{n})', '-vsync', '0', '-frames:v', '1', str(frame)], check=True)
            res[t] = compare(previews[t], load(frame))
        report['mp4'] = res

        # GIF
        if gif_path:
            res = {}
            gif = Image.open(gif_path)
            delays = []
            frames = []
            try:
                while True:
                    delays.append(gif.info.get('duration', 0))
                    frames.append(gif.convert('RGB').copy())
                    gif.seek(gif.tell() + 1)
            except EOFError:
                pass
            report['gif_meta'] = {'frames': len(frames), 'delay_ms': sorted(set(delays)), 'size': frames[0].size, 'loop': gif.info.get('loop')}
            starts = np.cumsum([0] + delays[:-1]) / 1000
            for t in times:
                i = int(np.searchsorted(starts, t + 1e-6) - 1)
                frames[i].save(OUT / f'gif-{t}.png')
                res[t] = compare(previews[t], load(OUT / f'gif-{t}.png'))
            report['gif'] = res

        # SVG parado (o que o Figma e outros programas mostram): pose de repouso
        static = re.sub(r'<animate[^>]*/>', '', svg_path.read_text())
        (OUT / 'static.svg').write_text(static)
        before = await page.evaluate('snapshot()')
        await page.evaluate('''() => { state.layers.forEach(l => { l.start = 0; STAGES.forEach(k => l.stages[k].effects = []); }); renderAll(); seek(0); }''')
        rest = await canvas_shot()
        Image.fromarray(rest.astype(np.uint8)).save(OUT / 'preview-rest.png')
        await page.evaluate(f'restore({json.dumps(before)})')
        await sp.goto((OUT / 'static.svg').as_uri())
        chrome_static = load(await sp.screenshot(clip={'x': 0, 'y': 0, 'width': W, 'height': H}))
        Image.fromarray(chrome_static.astype(np.uint8)).save(OUT / 'static-chrome.png')
        subprocess.run(['rsvg-convert', '-w', str(W), '-h', str(H), '-b', 'white', '-o', str(OUT / 'static-rsvg.png'), str(OUT / 'static.svg')], check=True)
        report['static_chrome_vs_rest'] = compare(rest, chrome_static)
        report['static_rsvg_vs_rest'] = compare(rest, load(OUT / 'static-rsvg.png'))
        report['errors'] = errors
        await browser.close()
    if '--summary' in sys.argv:
        for k in ['svg', 'figma_player', 'mp4', 'gif']:
            if k in report: print(f'{k:13} pior: {max(v["bad"] for v in report[k].values())}% de pixels diferentes')
        print('svg parado   ', report['static_chrome_vs_rest']['bad'], '% (Chrome) ·', report['static_rsvg_vs_rest']['bad'], '% (renderizador externo)')
        print('erros        ', report['errors'])
    else:
        print(json.dumps(report, indent=1, ensure_ascii=False))


asyncio.run(main())
