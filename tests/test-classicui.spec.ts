import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { init } from './util'

const WEBPANEL = 'fcitx://config/addon/webpanel'
const THEMES = '/home/web_user/.local/share/fcitx5/themes'
const CONF = '/home/web_user/.config/fcitx5/conf/classicui.conf'
// 1x1 white PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='

function addTheme(page: Page, name: string, conf: string) {
  return page.evaluate(({ dir, conf, png }) => {
    window.fcitx.Module.FS.mkdirTree(dir)
    window.fcitx.Module.FS.writeFile(`${dir}/theme.conf`, conf)
    window.fcitx.Module.FS.writeFile(`${dir}/panel.png`, Uint8Array.from(atob(png), c => c.charCodeAt(0)))
  }, { dir: `${THEMES}/${name}`, conf, png: PNG })
}

function readConf(page: Page) {
  return page.evaluate(path => window.fcitx.Module.FS.readFile(path, { encoding: 'utf8' }), CONF)
}

function getPicker(page: Page) {
  return page.evaluate((uri) => {
    const basic = (window.fcitx.getConfig(uri) as any).Children.find((child: any) => child.Option === 'Basic')
    return {
      option: basic.Children.find((child: any) => child.Option === 'ClassicTheme'),
      value: basic.Value.ClassicTheme,
    }
  }, WEBPANEL)
}

test('Pick a classic theme in the Theme Editor', async ({ page }) => {
  await init(page)
  await addTheme(page, 'test', '[Metadata]\nName=Test Theme\n[InputPanel/Background]\nImage=panel.png\n')

  const { option, value } = await getPicker(page)
  expect(option.Enum).toEqual({ 0: '', 1: 'test' })
  expect(option.EnumI18n[1]).toBe('Test Theme')
  expect(value).toBe('')

  await page.evaluate(uri => window.fcitx.setConfig(uri, {
    Basic: { ClassicTheme: 'test' },
  }), WEBPANEL)
  await expect(page.locator('#fcitx-theme')).toHaveClass(/fcitx-classicui/)
  await expect(page.locator('.fcitx-decoration')).toHaveCSS('border-image-source', /^url\("blob:/)
  expect(await readConf(page)).toContain('Theme=test\n')
  expect((await getPicker(page)).value).toBe('test')

  await page.evaluate(uri => window.fcitx.setConfig(uri, {
    Basic: { ClassicTheme: '' },
  }), WEBPANEL)
  await expect(page.locator('#fcitx-theme')).not.toHaveClass(/fcitx-classicui/)
})

test('Selection survives reload', async ({ page }) => {
  await init(page)
  await addTheme(page, 'test', '[InputPanel]\nNormalColor=#ff0000\n')
  await page.evaluate(() => new Promise<void>((resolve) => {
    window.fcitx.Module.IDBFS.onAutoPersistStateChanged = (active: boolean) => {
      if (!active) {
        resolve()
      }
    }
    window.fcitx.setClassicThemeName('test')
  }))
  await init(page)
  expect(await page.evaluate(() => window.fcitx.getClassicThemeName())).toBe('test')
  await expect(page.locator('#fcitx-theme')).toHaveClass(/fcitx-classicui/)
})

test('classicui.conf keeps its other lines', async ({ page }) => {
  await init(page)
  await addTheme(page, 'test', '[InputPanel]\n')
  await page.evaluate((path) => {
    window.fcitx.Module.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')))
    window.fcitx.Module.FS.writeFile(path, '# Vertical Candidate List\nVertical Candidate List=False\n\n# Theme\nTheme=default\nFont="Sans 10"\n')
  }, CONF)
  await page.evaluate(() => window.fcitx.setClassicThemeName('test'))
  expect(await readConf(page)).toBe('# Vertical Candidate List\nVertical Candidate List=False\n\n# Theme\nTheme=test\nFont="Sans 10"\n')
})

test('Invalid theme names are rejected', async ({ page }) => {
  await init(page)
  for (const name of ['../x', 'a/b', '.hidden', 'a\nFont=x']) {
    const error = await page.evaluate((name) => {
      try {
        window.fcitx.setClassicThemeName(name)
        return ''
      }
      catch (e) {
        return String(e)
      }
    }, name)
    expect(error, JSON.stringify(name)).toContain('Invalid theme name')
  }
})

// Install a zip, as the site's Upload skin button does; returns the result or the error.
function upload(page: Page, files: Record<string, string>) {
  return page.evaluate(({ files, png }) => {
    const encoder = new TextEncoder()
    const manifest = Object.fromEntries(Object.entries(files).map(([path, content]) => [
      path,
      content === 'PNG'
        ? Uint8Array.from(atob(png), c => c.charCodeAt(0))
        : encoder.encode(content),
    ]))
    try {
      return window.fcitx.installClassicTheme(window.fcitx.UZIP.encode(manifest))
    }
    catch (e) {
      return String(e)
    }
  }, { files, png: PNG })
}

function exists(page: Page, path: string) {
  return page.evaluate(path => window.fcitx.Module.FS.analyzePath(path).exists, path)
}

test('Upload a zip of theme folders', async ({ page }) => {
  await init(page)
  const result = await upload(page, {
    'aola/theme.conf': '[Metadata]\nName=Aola\n[InputPanel/Background]\nImage=panel.png\n',
    'aola/panel.png': 'PNG',
    'aola/.DS_Store': 'junk',
    '__MACOSX/aola/._theme.conf': 'junk',
  })
  expect(result).toEqual(['aola'])
  expect(await page.evaluate(() => window.fcitx.getClassicThemeName())).toBe('aola')
  await expect(page.locator('.fcitx-decoration')).toHaveCSS('border-image-source', /^url\("blob:/)
  expect(await exists(page, `${THEMES}/aola/panel.png`)).toBe(true)
  expect(await exists(page, `${THEMES}/aola/.DS_Store`)).toBe(false)
  expect(await exists(page, `${THEMES}/__MACOSX`)).toBe(false)
  expect((await getPicker(page)).option.EnumI18n[1]).toBe('Aola')
})

test('Upload a theme whose files are at the top of the zip', async ({ page }) => {
  await init(page)
  expect(await upload(page, {
    'theme.conf': '[Metadata]\nName=My/Theme\n[InputPanel]\nNormalColor=#ff0000\n',
  })).toEqual(['My-Theme'])
  expect(await exists(page, `${THEMES}/My-Theme/theme.conf`)).toBe(true)
  await expect(page.locator('#fcitx-theme')).toHaveClass(/fcitx-classicui/)
})

test('Uploading a theme again replaces it and stays in its folder', async ({ page }) => {
  await init(page)
  await upload(page, { 'x/theme.conf': '[InputPanel]\n', 'x/old.png': 'PNG' })
  await upload(page, {
    'x/theme.conf': '[InputPanel]\n',
    'x/../../../.config/fcitx5/profile': 'overwritten',
    '/etc/passwd': 'overwritten',
  })
  expect(await exists(page, `${THEMES}/x/old.png`)).toBe(false)
  expect(await exists(page, `${THEMES}/x/theme.conf`)).toBe(true)
  expect(await page.evaluate(() => {
    const path = '/home/web_user/.config/fcitx5/profile'
    return window.fcitx.Module.FS.analyzePath(path).exists && window.fcitx.Module.FS.readFile(path, { encoding: 'utf8' })
  })).not.toBe('overwritten')
  expect(await exists(page, '/etc/passwd') && await page.evaluate(() => window.fcitx.Module.FS.readFile('/etc/passwd', { encoding: 'utf8' }))).not.toBe('overwritten')
})

test('A zip without a theme, or not a zip, installs nothing', async ({ page }) => {
  await init(page)
  expect(await upload(page, { 'readme.txt': 'hello' })).toEqual([])
  expect(await page.evaluate(() => window.fcitx.installClassicTheme(new TextEncoder().encode('not a zip at all, just some text').buffer))).toEqual([])
  expect(await page.evaluate(() => window.fcitx.installClassicTheme(new ArrayBuffer(0)))).toEqual([])
  expect(await page.evaluate(() => window.fcitx.getClassicThemeName())).toBe('')
})
