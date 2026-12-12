"""Run against a fresh gateway. Requires Playwright for Python and Chromium."""
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

base = os.getenv('BASE_URL', 'http://127.0.0.1:8080').rstrip('/')
screens = os.getenv('SCREEN_DIR')
errors, origins, calls, bad_responses = [], set(), [], []


def on_request(req):
    u = urlsplit(req.url)
    origins.add(u.scheme + '://' + u.netloc)
    if u.path.startswith('/api/'):
        calls.append(u.path)


def record(page, name):
    if screens:
        Path(screens).mkdir(parents=True, exist_ok=True)
        page.wait_for_timeout(650)
        page.screenshot(path=str(Path(screens, name + '.png')), full_page=True)


def verify_width(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    for element in page.locator('.node, .row, .meta, .panel-head, .endpoint, .actions:visible').all():
        assert element.evaluate('e => e.scrollWidth <= e.clientWidth + 1')


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
    print('Chromium', browser.version)
    page = browser.new_page()
    page.set_default_timeout(5000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    page.on('request', on_request)
    page.on('requestfailed', lambda req: errors.append(req.url))
    page.on('response', lambda r: bad_responses.append(r.status) if r.status >= 400 else None)
    for width, height in [(1920, 1080), (1440, 900), (1024, 768), (768, 1024), (390, 844), (320, 700)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.goto(base)
        page.wait_for_selector('#summary:has-text("3 of 3 passed")')
        verify_width(page)
        assert page.locator('#inventory .tag').inner_text() == 'Modern'
        assert page.locator('#users .tag').inner_text() == 'Legacy'
        for item in ['users', 'orders', 'inventory']:
            row = page.locator('#' + item)
            assert row.locator('.http').inner_text() == '200'
            assert row.locator('.duration').inner_text().endswith(' ms')
        if width in (1920, 390):
            record(page, 'healthy-' + str(width))
            page.locator('#users .send').click()
            page.wait_for_selector('#response:has-text("Legacy Monolith")')
            page.locator('#inventory .send').click()
            page.wait_for_selector('#response:has-text("Modernized Microservice")')
            page.locator('#headers-tab').click()
            page.wait_for_selector('#response:has-text("x-served-by")')
            page.locator('#body-tab').click()
            for expected in ['Legacy', 'Modern']:
                page.locator('#switch').click()
                page.locator('#confirm').click()
                page.wait_for_selector('#inventory .tag:has-text("' + expected + '")')
                page.wait_for_selector('#notice:has-text("2 events matched")')
                assert page.locator('#summary').inner_text() == '3 of 3 passed'
            page.locator('#migration-link').click()
            page.wait_for_selector('#migration:visible')
            assert page.locator('#migration').inner_text().count('AI design review') == 1
            record(page, 'plan-' + str(width))
            page.locator('#overview-link').click()
            page.locator('#run').click()
            page.wait_for_selector('#run:enabled')
        print('PASS', width, 'x', height, '• status, source, latency, no horizontal overflow')
    assert origins == {base}, origins
    assert set(calls) == {'/api/users', '/api/orders', '/api/inventory'}
    assert not errors and not bad_responses, (errors, bad_responses)
    print('One origin:', base, '•', len(calls), 'API requests • 0 page/console/network errors')
    print('PASS desktop and mobile • request buttons, headers, rollback, promotion, plan')
    browser.close()
