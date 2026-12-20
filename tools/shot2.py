import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for scheme in ["light", "dark"]:
            for w, h, tag in [(1440, 900, "desk"), (390, 844, "mobile")]:
                pg = await b.new_page(viewport={"width": w, "height": h}, color_scheme=scheme)
                errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
                await pg.goto("http://localhost:8765/index.html", wait_until="load"); await pg.wait_for_timeout(600)
                if tag == "desk": await pg.screenshot(path=f"/tmp/{scheme}_{tag}_home.png")
                await pg.goto("http://localhost:8765/index.html?from=ATL&to=MCO", wait_until="load"); await pg.wait_for_timeout(1500)
                await pg.screenshot(path=f"/tmp/{scheme}_{tag}_app.png")
                print(scheme, tag, errs)
        pg = await b.new_page(viewport={"width": 1440, "height": 900}, color_scheme="light")
        await pg.goto("http://localhost:8765/index.html?from=ATL&to=MCO", wait_until="load"); await pg.wait_for_timeout(1200)
        await pg.click("#theme"); await pg.wait_for_timeout(500)
        print("toggled to", await pg.evaluate("document.documentElement.dataset.theme"), await pg.evaluate("localStorage.getItem('fc-theme')"))
        await b.close()
asyncio.run(main())
