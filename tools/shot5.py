import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={"width": 1440, "height": 900})
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://localhost:8765/index.html?from=ORD&to=LGA", wait_until="load"); await pg.wait_for_timeout(1800)
        z0 = await pg.evaluate("document.querySelector('.leaflet-proxy') ? getComputedStyle(document.querySelector('.leaflet-map-pane')).transform : ''")
        y0 = await pg.evaluate("scrollY")
        await pg.mouse.move(700, 500); await pg.mouse.wheel(0, 400); await pg.wait_for_timeout(300)
        await pg.screenshot(path="/tmp/v5_wheel.png")
        y1 = await pg.evaluate("scrollY")
        names = await pg.evaluate("[...document.querySelectorAll('.opt-name')].map(e=>e.textContent)")
        dl = [n for n in names if n.startswith('DL 2503')]
        print("page scrolled:", y0, "->", y1, "| DL 2503 rows:", dl, "| errors:", errs)
        await b.close()
asyncio.run(main())
