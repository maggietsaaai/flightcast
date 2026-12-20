import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={"width": 1440, "height": 900}, color_scheme="light")
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/index.html?from=ORD&to=DEN", wait_until="load"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path="/tmp/v3_app.png")
        await pg.evaluate("document.querySelector('.card').scrollTop = 0")
        card = await pg.query_selector(".card"); await card.screenshot(path="/tmp/v3_card.png")
        await pg.evaluate("document.getElementById('model').scrollIntoView()"); await pg.wait_for_timeout(300)
        await pg.screenshot(path="/tmp/v3_model.png", full_page=False)
        await pg.click(".seg button[data-k=mae_bad]"); await pg.wait_for_timeout(500)
        el = await pg.query_selector("#charts"); await el.screenshot(path="/tmp/v3_charts_bad.png")
        print(errs); await b.close()
asyncio.run(main())
