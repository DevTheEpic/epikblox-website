extends RefCounted
class_name EpikLaunch
static func parse(value: String) -> Dictionary:
	if value.length()>512 or "#" in value or "\\" in value: return {}
	var regex = RegEx.new(); regex.compile("^epikblox://(play|build)/?(?:\\?(.*))?$")
	var match_value = regex.search(value)
	if not match_value: return {}
	var action = match_value.get_string(1); var params = {}
	var query = match_value.get_string(2)
	if not query.is_empty():
		for part in query.split("&"):
			var pair = part.split("=",true,1)
			if pair.size()!=2: return {}
			var key = pair[0].uri_decode(); var text_value = pair[1].uri_decode()
			if params.has(key) or key not in (["game"] if action=="build" else ["game","serverId"]): return {}
			params[key] = text_value
	var uuid = RegEx.new(); uuid.compile("^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")
	if action=="build":
		if params.has("game") and not uuid.search(params.game): return {}
	else:
		var game = str(params.get("game","")); var community = RegEx.new(); community.compile("^community:[1-9][0-9]{0,14}$")
		if game not in ["crossroads","test","terrian-test","doomspire","fencing","midnight-sword-fight","moon-falling","speeding-wall","teapots-of-doom"] and not community.search(game): return {}
		if params.has("serverId") and not uuid.search(params.serverId): return {}
	params.action = action; return params
