import asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright
D = Path(__file__).parent
async def main():
    r = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
        page = await ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await page.goto('http://localhost:8766/'); await page.wait_for_timeout(400)
        if await page.eval_on_selector('#welcome', 'e => e.open'): await page.click('#welcome .primary')
        await page.evaluate('newProject()')
        await page.set_input_files('#file', [str(D / 'a.png'), str(D / 'pt.svg')]); await page.wait_for_timeout(600)
        n = lambda: page.locator('.tl-row[data-layer]').count()
        r['layers'] = await n()
        # visibilidade: camada oculta não aparece na prévia nem no SVG
        await page.click('.tl-row[data-layer] >> nth=0 >> .eye')
        r['hidden_in_preview'] = await page.eval_on_selector_all('#canvas .layer.hidden', 'e => e.length')
        r['hidden_in_svg'] = await page.evaluate("buildSvg().split('<g id=\"camada').length - 1")
        await page.click('.tl-row[data-layer] >> nth=0 >> .eye')
        # desfazer / refazer
        await page.click('.tl-row[data-layer] >> nth=0 >> .tl-head')
        await page.keyboard.press('Control+d'); r['after_dup'] = await n()
        await page.keyboard.press('Control+z'); r['after_undo'] = await n()
        await page.keyboard.press('Control+Shift+z'); r['after_redo'] = await n()
        await page.keyboard.press('Delete'); r['after_delete'] = await n()
        # mover com setas
        x0 = await page.evaluate('selectedLayer()?.x ?? state.layers[0].x')
        await page.click('.tl-row[data-layer] >> nth=0 >> .tl-head')
        await page.keyboard.press('Shift+ArrowRight'); await page.wait_for_timeout(500)
        r['arrow_move'] = await page.evaluate('selectedLayer().x') - x0
        # renomear
        await page.dblclick('.tl-row[data-layer] >> nth=0 >> .lname'); await page.keyboard.type('Logo'); await page.keyboard.press('Enter')
        r['renamed'] = await page.inner_text('.tl-row[data-layer] >> nth=0 >> .lname')
        # reordenar arrastando a camada de cima para baixo
        order0 = await page.eval_on_selector_all('.tl-row[data-layer] .lname', 'e => e.map(x => x.textContent)')
        await page.drag_and_drop('.tl-row[data-layer] >> nth=0 >> .tl-head', '.tl-row[data-layer] >> nth=1 >> .tl-head', target_position={'x': 40, 'y': 40})
        r['reorder'] = [order0, await page.eval_on_selector_all('.tl-row[data-layer] .lname', 'e => e.map(x => x.textContent)')]
        # etapas, duração e repetição
        await page.click('.tl-row[data-layer] >> nth=0 >> .zone.k-loop'); await page.click('.fx-card >> nth=0')
        await page.fill('#compDuration', '2'); await page.keyboard.press('Enter')
        await page.click('button[aria-label="Repetir mais"]')
        r['loop_stage'] = await page.evaluate('[selectedLayer().stages.loop.duration, selectedLayer().stages.loop.repeat, compDuration()]')
        await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
        await page.fill('#compDuration', '9'); await page.keyboard.press('Enter')
        r['total_locked'] = await page.evaluate('[state.duration, state.durationLocked]')
        # canvas: trocar orientação
        await page.click('#canvasBtn'); await page.click('#swapWH'); await page.click('#canvasForm button[type=submit]')
        r['canvas'] = await page.inner_text('#canvasSize')
        # trocar imagem mantém efeitos
        await page.click('.tl-row[data-layer] >> nth=0 >> .tl-head')
        fx_before = await page.evaluate('JSON.stringify(selectedLayer().stages)')
        await page.set_input_files('#replaceFile', str(D / 'styled.svg')); await page.wait_for_timeout(500)
        r['replace_keeps_fx'] = fx_before == await page.evaluate('JSON.stringify(selectedLayer().stages)')
        # salvar e abrir projeto
        await page.click('.menu summary')
        async with page.expect_download() as dl: await page.click('#saveProject')
        d = await dl.value; await d.save_as(D / 'out2' / 'p.atelie.json')
        snap = await page.evaluate('snapshot()')
        await page.evaluate('newProject()')
        await page.set_input_files('#projectFile', str(D / 'out2' / 'p.atelie.json')); await page.wait_for_timeout(600)
        r['roundtrip'] = snap == await page.evaluate('snapshot()')
        # autosave: recarregar restaura
        await page.wait_for_timeout(900); await page.reload(); await page.wait_for_timeout(900)
        r['autosave'] = snap == await page.evaluate('snapshot()')
        r['errors'] = errs
        await b.close()
    print(json.dumps(r, ensure_ascii=False))
asyncio.run(main())
