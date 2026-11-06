"""Import unmodified assets and literal UI configuration from the pinned CoreScripts.

Lua Instances/services are bound to DOM/Epikblox by game-ui-2017.js. This is
a source port, not a Lua VM: the untouched original scripts remain in reference.
"""
from pathlib import Path
import concurrent.futures, hashlib, json, re, urllib.request

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / 'reference/roblox-2017'
ORIGINAL = REF / 'original'
BASE = 'https://archive.roblonium.com/Client/Windows/RobloxStudio/main%20%28roblox.com%29/2017/8.2017/August%2016%20%280.303.1.144437%29/version-0e0f1b65440542cf/content/'
FILES = [
 'CoreScriptsRoot/CoreScripts/Topbar.lua',
 'CoreScriptsRoot/Modules/TopbarConstants.lua',
 'CoreScriptsRoot/Modules/BackpackScript.lua',
 'CoreScriptsRoot/Modules/PlayerlistModule.lua',
 'CoreScriptsRoot/Modules/Settings/SettingsHub.lua',
 'CoreScriptsRoot/Modules/Settings/SettingsPageFactory.lua',
 'CoreScriptsRoot/Modules/Settings/Pages/Players.lua',
 'CoreScriptsRoot/Modules/Settings/Pages/GameSettings.lua',
 'CoreScriptsRoot/Modules/Settings/Pages/ReportAbuseMenu.lua',
 'CoreScriptsRoot/Modules/Settings/Pages/Help.lua',
 'CoreScriptsRoot/Modules/Settings/Pages/Record.lua',
 'CoreScriptsRoot/Modules/Settings/Utility.lua',
 'CoreScriptsRoot/Modules/Server/ClientChat/DefaultClientChatModules/ChatSettings.lua',
 'PlayerScripts/StarterPlayerScripts/ControlScript/MasterControl/TouchJump.lua',
 'PlayerScripts/StarterPlayerScripts/ControlScript/MasterControl/Thumbstick.lua',
 'CoreScriptsRoot/Modules/Server/ClientChat/BubbleChat/BubbleChat.lua',
]
source_manifest = json.loads((REF / 'source-manifest.json').read_text())
sources = {}
for name in FILES:
 raw = (ORIGINAL / name).read_bytes()
 assert hashlib.sha256(raw).hexdigest() == source_manifest['sha256'][name], name
 sources[name] = raw.decode()
text = '\n'.join(sources.values())
paths = ['textures/ui/' + name for name in [
 'Menu/Hamburger.png', 'Menu/HamburgerDown.png', 'Chat/Chat.png', 'Chat/ChatDown.png',
 'Chat/ToggleChat.png', 'Chat/ToggleChatDown.png', 'Chat/MessageCounter.png',
 'Backpack/Backpack.png', 'Backpack/Backpack_Down.png', 'Backpack/ScrollUpArrow.png',
 'Settings/MenuBarIcons/PlayersTabIcon.png', 'Settings/MenuBarIcons/GameSettingsTab.png',
 'Settings/MenuBarIcons/ReportAbuseTab.png', 'Settings/MenuBarIcons/HelpTab.png',
 'Settings/MenuBarIcons/RecordTab.png', 'Settings/MenuBarAssets/MenuButton.png',
 'Settings/MenuBarAssets/MenuButtonSelected.png',
 'Settings/Players/ReportFlagIcon.png', 'Settings/Players/AddFriendIcon.png',
 'Settings/Help/LeaveIcon.png', 'Settings/Help/ResetIcon.png', 'Settings/Help/EscapeIcon.png',
 'Settings/Slider/BarLeft.png', 'Settings/Slider/SelectedBarLeft.png',
 'Settings/Slider/BarRight.png', 'Settings/Slider/SelectedBarRight.png',
 'Settings/Slider/Left.png', 'Settings/Slider/Right.png', 'Settings/Slider/Less.png', 'Settings/Slider/More.png',
 'Settings/DropDown/DropDown.png', 'TouchControlsSheet.png',
 'icon_friends_16.png', 'icon_friendrequestsent_16.png', 'icon_friendrequestrecieved-16.png',
 'PlayerList/BlockedIcon.png', 'dialog_white.png', 'dialog_tail.png',
]]
for path in paths:
 assert 'rbxasset://' + path in text, path

def asset(path):
 dest = ROOT / 'epikblox-blank/public/assets/ui-2017' / path.removeprefix('textures/ui/')
 if dest.exists(): raw = dest.read_bytes()
 else:
  try:
   with urllib.request.urlopen(BASE + path.replace('RecordTab.png','RecordTab%402x.png'), timeout=35) as response: raw = response.read()
  except Exception as e: raise RuntimeError(path + ': ' + str(e)) from e
  assert raw.startswith(b'\x89PNG\r\n\x1a\n'), path
  dest.parent.mkdir(parents=True, exist_ok=True); dest.write_bytes(raw)
 copy = ROOT / 'dist' / dest.relative_to(ROOT / 'epikblox-blank/public')
 copy.parent.mkdir(parents=True, exist_ok=True); copy.write_bytes(raw)
 return path, {'sha256': hashlib.sha256(raw).hexdigest(), 'bytes': len(raw), 'url': BASE + path.replace('RecordTab.png','RecordTab%402x.png')}

with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
 assets = dict(pool.map(asset, paths))
(REF / 'assets-2017-manifest.json').write_text(json.dumps({'build':'0.303.1.144437 (2017-08-16)', 'assets':assets}, indent=2)+'\n')

def literal(src, name):
 match = re.search(r'(?:\b|\.)'+re.escape(name)+r'\s*=\s*([^\n;]+)', src)
 assert match, name
 value = match[1].split('--')[0].strip()
 if value in ('true','false'): return value == 'true'
 if re.fullmatch(r'[\d.]+', value): return float(value) if '.' in value else int(value)
 color = re.fullmatch(r'Color3.new\(([^)]+)\)', value)
 if color:
  def channel(c):
   nums = c.strip().split('/'); return round(float(nums[0]) / (float(nums[1]) if len(nums)>1 else 1) * 255)
  return [channel(c) for c in color[1].split(',')]
 raise ValueError((name,value))

top = sources[FILES[1]]; backpack = sources[FILES[2]]; chat = sources[FILES[12]]
config = {'commit':source_manifest['commit'], 'topbar': {k:literal(top,k) for k in [
 'TOPBAR_THICKNESS','USERNAME_CONTAINER_WIDTH','COLUMN_WIDTH','NAME_LEADERBOARD_SEP_WIDTH',
 'TOPBAR_BACKGROUND_COLOR','TOPBAR_TRANSLUCENT_TRANSPARENCY','HEALTH_BACKGROUND_COLOR',
 'HEALTH_RED_COLOR','HEALTH_YELLOW_COLOR','HEALTH_GREEN_COLOR']},
 'backpack':{k:literal(backpack,k) for k in ['ICON_SIZE','ICON_BUFFER','BACKGROUND_FADE','SLOT_EQUIP_COLOR','SLOT_EQUIP_THICKNESS']},
 'chat':{k:literal(chat,k) for k in ['ShowChannelsBar','ChatWindowTextSize','ChatBarTextSize','ChatWindowTextSizePhone','ChatWindowBackgroundFadeOutTime','ChatWindowTextFadeOutTime','ChatDefaultFadeDuration']},
 'tabs':[]}
for name in FILES[6:11]:
 src=sources[name]
 label=re.search(r'TabHeader.Icon.Title.Text\s*=\s*"([^"]+)"',src)[1]
 imgs=re.findall(r'TabHeader.Icon.Image\s*=([^\n]+)',src)[0]
 path=re.findall(r'rbxasset://textures/ui/([^"\n]+)',imgs)[-1]
 config['tabs'].append({'label':label,'image':'/assets/ui-2017/'+path})
out='// Generated from pinned Roblox CoreScripts literals; do not hand-edit.\nexport const CORE_UI_2017 = '+json.dumps(config,indent=2)+';\n'
for dest in ['epikblox-blank/public/core-ui-2017-source.js','dist/core-ui-2017-source.js']:
 (ROOT/dest).write_text(out)
print('Imported',len(assets),'unaltered 2017 images and source configuration.')
