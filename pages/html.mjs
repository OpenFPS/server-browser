// Fill repository names into a page, so they are only written down in the game's pages/project.js.
import {game,browser} from '../game/pages/project.js'
export const names=html=>String(html).replaceAll('__GAME__',game).replaceAll('__BROWSER__',browser)
