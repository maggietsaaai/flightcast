import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for scheme in ["light", "dark"]:
            pg = await b.new_page(viewport={"width": 1440, "height": 900}, color_scheme=scheme)
            errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
            await pg.goto("http://localhost:8765/index.html?from=ORD&to=LGA", wait_until="load"); await pg.wait_for_timeout(1500)
            await pg.screenshot(path=f"/tmp/v4_{scheme}_app.png")
            await pg.evaluate("document.querySelector('details.tech').open = true; document.getElementById('model').scrollIntoView()"); await pg.wait_for_timeout(400)
            m = await pg.query_selector("#model"); await m.screenshot(path=f"/tmp/v4_{scheme}_model.png")
            print(scheme, errs)
        pg = await b.new_page(viewport={"width": 390, "height": 844})
        await pg.goto("http://localhost:8765/index.html?from=ORD&to=LGA", wait_until="load"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path="/tmp/v4_mobile.png", full_page=True)
        await b.close()
asyncio.run(main())
