// Fcitx5 classic UI themes, in Fcitx5's own format and locations:
// a theme is a folder <name>/ with theme.conf and images, in
// ~/.local/share/fcitx5/themes/ or /usr/share/fcitx5/themes/ (a plugin zip
// containing share/fcitx5/themes/<name>/ installs there), and the selected
// theme is Theme=<name> in ~/.config/fcitx5/conf/classicui.conf.
import { lsDir, traverseSync } from './fs'
import Module from './module'

const HOME = '/home/web_user'
const CONF_DIR = `${HOME}/.config/fcitx5/conf`
const CONF = `${CONF_DIR}/classicui.conf`
const THEME_DIRS = [`${HOME}/.local/share/fcitx5/themes`, '/usr/share/fcitx5/themes']
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}
const OPTION = 'ClassicTheme'
const NEWLINE = /\r?\n/
const THEME_LINE = /^\s*Theme\s*=/

const decoder = new TextDecoder()
let objectURLs: string[] = []

function readText(path: string) {
  try {
    return decoder.decode(Module.FS.readFile(path))
  }
  catch {
    return undefined
  }
}

// Value of key in section ('' for keys before any section) of an ini text.
function iniValue(text: string, section: string, key: string) {
  let current = ''
  for (const raw of text.split(NEWLINE)) {
    const line = raw.trim()
    if (line.startsWith('[') && line.endsWith(']')) {
      current = line.slice(1, -1)
      continue
    }
    const i = line.indexOf('=')
    if (current === section && i > 0 && line.slice(0, i).trim() === key) {
      const value = line.slice(i + 1).trim()
      return value.length >= 2 && value.startsWith('"') && value.endsWith('"')
        ? value.slice(1, -1)
        : value
    }
  }
  return undefined
}

function themeDir(name: string) {
  if (!name || name.includes('/') || name.startsWith('.')) {
    return undefined
  }
  // User themes shadow system themes, as in Fcitx5.
  return THEME_DIRS.map(dir => `${dir}/${name}`).find(dir => readText(`${dir}/theme.conf`) !== undefined)
}

export function getClassicThemes() {
  const themes: { name: string, displayName: string }[] = []
  for (const dir of THEME_DIRS) {
    let names: string[]
    try {
      names = lsDir(dir)
    }
    catch {
      continue
    }
    for (const name of names) {
      const conf = readText(`${dir}/${name}/theme.conf`)
      if (conf !== undefined && !themes.some(theme => theme.name === name)) {
        themes.push({ name, displayName: iniValue(conf, 'Metadata', 'Name') || name })
      }
    }
  }
  return themes
}

export function getClassicThemeName() {
  return iniValue(readText(CONF) ?? '', '', 'Theme') ?? ''
}

export function setClassicThemeName(name: string) {
  const lines = (readText(CONF) ?? '').split(NEWLINE).filter(line => line && !THEME_LINE.test(line))
  Module.FS.mkdirTree(CONF_DIR)
  Module.FS.writeFile(CONF, [`Theme=${name}`, ...lines, ''].join('\n'))
  applyClassicTheme()
}

// Send the selected theme's theme.conf and images to the candidate window.
export function applyClassicTheme() {
  if (typeof document === 'undefined' || !globalThis.fcitx.setClassicTheme) {
    return
  }
  const oldURLs = objectURLs
  objectURLs = []
  const dir = themeDir(getClassicThemeName())
  const files: Record<string, string> = {}
  if (dir) {
    traverseSync(undefined, (path) => {
      const type = IMAGE_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()]
      if (type) {
        const url = URL.createObjectURL(new Blob([
          Module.FS.readFile(path) as Uint8Array<ArrayBuffer>,
        ], { type }))
        objectURLs.push(url)
        files[path.slice(dir.length + 1)] = url
      }
    }, undefined)(dir)
  }
  globalThis.fcitx.setClassicTheme(dir
    ? readText(`${dir}/theme.conf`)!
    : '', files)
  oldURLs.forEach(url => URL.revokeObjectURL(url))
}

// Show a theme picker in the webpanel config (Theme Editor → Basic).
export function addClassicThemeOption(config: any) {
  const basic = config?.Children?.find((child: any) => child.Option === 'Basic')
  if (!basic?.Children || !basic.Value) {
    return
  }
  const themes = getClassicThemes()
  const current = getClassicThemeName()
  const names = [
    '',
    ...themes.map(theme => theme.name),
  ]
  if (current && !names.includes(current)) {
    names.push(current)
  }
  const index = basic.Children.findIndex((child: any) => child.Option === 'DefaultTheme')
  basic.Children.splice(index + 1, 0, {
    Children: null,
    DefaultValue: '',
    Description: 'Classic UI theme',
    Enum: Object.fromEntries(names.map((name, i) => [
      String(i),
      name,
    ])),
    EnumI18n: Object.fromEntries(names.map((name, i) => [
      String(i),
      name
        ? themes.find(theme => theme.name === name)?.displayName ?? name
        : 'None',
    ])),
    Option: OPTION,
    Type: 'Enum',
    Value: current,
  })
  basic.Value[OPTION] = current
}

// Apply and strip the picker's value before the rest goes to C++.
export function takeClassicThemeOption(json: any) {
  const name = json?.Basic?.[OPTION]
  if (typeof name !== 'string') {
    return json
  }
  const { [OPTION]: _, ...basic } = json.Basic
  if (name !== getClassicThemeName()) {
    setClassicThemeName(name)
  }
  return { ...json, Basic: basic }
}
