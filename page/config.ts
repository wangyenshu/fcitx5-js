import { addClassicThemeOption, takeClassicThemeOption } from './classicui'
import Module from './module'

const WEBPANEL = 'fcitx://config/addon/webpanel'

export function getConfig(uri: string) {
  const config = JSON.parse(Module.ccall('get_config', 'string', ['string'], [uri]))
  if (uri === WEBPANEL) {
    addClassicThemeOption(config)
  }
  return config
}

export function setConfig(uri: string, json: object) {
  if (uri === WEBPANEL) {
    json = takeClassicThemeOption(json)
  }
  return Module.ccall('set_config', null, ['string', 'string'], [
    uri,
    JSON.stringify(json),
  ])
}

export function getAddons() {
  return JSON.parse(Module.ccall('get_addons', 'string', [], []))
}
