import asyncio, json, re, subprocess
from pathlib import Path
from PIL import Image
import numpy as np
from playwright.async_api import async_playwright
D = Path(__file__).parent; OUT = D / 'out2'; OUT.mkdir(exist_ok=True)
async def main():
    r = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1600, 'height': 1000}, accept_downloads=True)
        page = await ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto('http://localhost:8766/'); await page.wait_for_timeout(400)
        if await page.eval_on_selector('#welcome', 'e => e.open'): await page.click('#welcome .primary')
        await page.evaluate('newProject()')
        await page.set_input_files('#file', [str(D / 'pic.webp'), str(D / 'a.png')]); await page.wait_for_timeout(800)
        r['webp'] = await page.evaluate("[...assets.values()].filter(a=>/pic/.test(a.name)).map(a=>[a.src.slice(0,22), a.width, a.height])")
        await page.click('#canvasBtn'); await page.fill('#cw', '641'); await page.fill('#ch', '361'); await page.click('#canvasForm button[type=submit]')
        await page.evaluate("""() => mutate(() => { const l = state.layers[0]; l.stages.in.effects.push({effect:'fadeIn',intensity:100}); l.stages.loop.effects.push({effect:'spin',intensity:100,rotation:'cw'}); state.loop = false; })""")
        r['bg'] = await page.evaluate('state.canvas.background')
        async def export(item, name):
            await page.click('#export')
            async with page.expect_download(timeout=120000) as dl: await page.click(item)
            d = await dl.value; await d.save_as(OUT / name); return OUT / name
        gif = await export('#exportGif', 't.gif'); mp4 = await export('#exportMp4', 't.mp4'); svg = await export('#exportSvg', 't.svg')
        r['toasts'] = await page.inner_text('#toasts')
        g = Image.open(gif); r['gif'] = {'size': g.size, 'loop': g.info.get('loop'), 'mode': g.mode, 'transparency': g.info.get('transparency')}
        g.seek(10); fr = np.asarray(g.convert('RGBA')); r['gif_corner_alpha'] = int(fr[0, 0, 3]); r['gif_center_alpha'] = int(fr[180, 320, 3])
        r['mp4'] = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', str(mp4)], capture_output=True, text=True).stdout.strip()
        r['svg_repeat'] = sorted(set(re.findall(r'repeatCount="([^"]+)"', svg.read_text())))
        r['svg_root'] = re.search(r'<svg[^>]*>', svg.read_text()).group(0)[:140]
        # projeto antigo com imagem rotulada errado (JPEG como PNG) e foto com EXIF
        fake = __import__('base64').b64encode((D / 'fake.png').read_bytes()).decode()
        photo = __import__('base64').b64encode((D / 'photo.jpg').read_bytes()).decode()
        payload = {'app': 'atelie-motion', 'version': 3, 'state': {'name': 'antigo', 'canvas': {'width': 400, 'height': 400, 'background': None, 'auto': False}, 'duration': 3, 'loop': True,
                   'layers': [{'id': 'L1', 'name': 'f', 'assetId': 'A1', 'x': 200, 'y': 200, 'scale': 1, 'rotation': 0, 'opacity': 1, 'visible': True, 'start': 0, 'stages': {'in': {'duration': .6, 'easing': 'smooth', 'effects': []}, 'loop': {'duration': 1.6, 'repeat': 1, 'effects': []}, 'out': {'duration': .5, 'easing': 'smooth', 'effects': []}}},
                              {'id': 'L2', 'name': 'p', 'assetId': 'A2', 'x': 100, 'y': 100, 'scale': 1, 'rotation': 0, 'opacity': 1, 'visible': True, 'start': 0, 'stages': {'in': {'duration': .6, 'easing': 'smooth', 'effects': []}, 'loop': {'duration': 1.6, 'repeat': 1, 'effects': []}, 'out': {'duration': .5, 'easing': 'smooth', 'effects': []}}}]},
                   'assets': [{'id': 'A1', 'name': 'f.png', 'src': 'data:image/png;base64,' + fake, 'width': 240, 'height': 120, 'vector': None},
                              {'id': 'A2', 'name': 'p.jpg', 'src': 'data:image/jpeg;base64,' + photo, 'width': 120, 'height': 240, 'vector': None}]}
        (OUT / 'old.atelie.json').write_text(json.dumps(payload))
        await page.set_input_files('#projectFile', str(OUT / 'old.atelie.json')); await page.wait_for_timeout(800)
        r['old'] = await page.evaluate("['A1','A2'].map(id => assets.get(id).src.slice(0, 23))")
        # a foto antiga deve vir em pé e sem EXIF depois de normalizada
        src = await page.evaluate("assets.get('A2').src")
        img = Image.open(__import__('io').BytesIO(__import__('base64').b64decode(src.split(',')[1])))
        r['old_photo'] = {'size': img.size, 'exif_orientation': img.getexif().get(0x0112)}
        r['errors'] = errs
        await b.close()
    print(json.dumps(r, indent=1, ensure_ascii=False))
asyncio.run(main())
