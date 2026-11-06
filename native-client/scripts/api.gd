extends Node
class_name EpikAPI
const SITE = "https://epikblox-website.justusguy421.workers.dev"
const UA = "EpikbloxApp/Desktop/1.290.11420 EpikbloxNative/0.2.1"
var cookies: Dictionary = {}
var user: Dictionary = {}

func call_api(path: String, method: int = HTTPClient.METHOD_GET, data: String = "", content_type: String = "application/json") -> Dictionary:
	if not path.begins_with("/") or path.begins_with("//"):
		return {"ok":false,"error":"Invalid service address."}
	var http = HTTPRequest.new()
	configure_proxy(http)
	http.timeout = 30.0
	http.max_redirects = 0
	http.body_size_limit = 32 * 1024 * 1024
	add_child(http)
	var headers = PackedStringArray(["User-Agent: " + UA, "Accept: application/json", "Origin: " + SITE, "Content-Type: " + content_type])
	var jar: Array[String] = []
	for key in cookies:
		jar.append(str(key) + "=" + str(cookies[key]))
	if not jar.is_empty():
		headers.append("Cookie: " + "; ".join(jar))
	var error = http.request(SITE + path, headers, method, data)
	if error != OK:
		http.queue_free()
		return {"ok":false,"error":"Could not start the connection."}
	var result = await http.request_completed
	http.queue_free()
	var location = ""
	for header in result[2]:
		var text = str(header)
		if text.to_lower().begins_with("set-cookie:"):
			var pair = text.substr(11).strip_edges().split(";",true,1)[0].split("=",true,1)
			if pair.size() == 2:
				if pair[1].is_empty(): cookies.erase(pair[0])
				else: cookies[pair[0]] = pair[1]
		if text.to_lower().begins_with("location:"): location = text.substr(9).strip_edges()
	if result[0] != HTTPRequest.RESULT_SUCCESS and not (result[0] == HTTPRequest.RESULT_REDIRECT_LIMIT_REACHED and result[1] in [301,302,303,307,308]):
		return {"ok":false,"error":"Connection interrupted. Check your connection and retry."}
	var parsed = JSON.parse_string(result[3].get_string_from_utf8())
	var body: Dictionary = parsed if parsed is Dictionary else {}
	body["status"] = result[1]
	body["ok"] = result[1] >= 200 and result[1] < 300
	body["location"] = location
	return body

func login(identifier: String, password: String, factor: String) -> Dictionary:
	var form = "identifier=" + identifier.uri_encode() + "&password=" + password.uri_encode() + "&twoFactorCode=" + factor.uri_encode()
	var result = await call_api("/login",HTTPClient.METHOD_POST,form,"application/x-www-form-urlencoded")
	if result.get("status",0) not in [302,303]: return result
	if "invalid_factor" in result.location: return {"ok":false,"error":"Enter your two-factor code."}
	if "invalid_login" in result.location: return {"ok":false,"error":"Username or password was not accepted."}
	var me = await call_api("/api/me")
	if not me.get("loggedIn",false): return {"ok":false,"error":me.get("error","Login could not finish.")}
	user = me
	return me

func logout() -> void:
	await call_api("/logout",HTTPClient.METHOD_POST,"","application/x-www-form-urlencoded")
	cookies.clear()
	user.clear()

static func configure_proxy(http: HTTPRequest) -> void:
	# Godot does not automatically use HTTPS_PROXY. Respect an explicitly configured HTTP proxy.
	var proxy = OS.get_environment("HTTPS_PROXY")
	if proxy.is_empty(): proxy = OS.get_environment("https_proxy")
	if not proxy.begins_with("http://"): return
	var authority = proxy.trim_prefix("http://").split("/")[0]
	if "@" in authority: return
	var pair = authority.split(":")
	if pair.size()==2 and pair[1].is_valid_int(): http.set_https_proxy(pair[0],int(pair[1]))

var portraits: Dictionary = {}
func portrait(path: String) -> Texture2D:
	if not path.begins_with("/api/avatar-image?"): return null
	if portraits.has(path): return portraits[path]
	var http = HTTPRequest.new(); configure_proxy(http); http.timeout = 15; http.max_redirects = 0; http.body_size_limit = 2*1024*1024; add_child(http)
	if http.request(SITE+path,PackedStringArray(["User-Agent: "+UA]))!=OK: http.queue_free(); return null
	var result = await http.request_completed; http.queue_free()
	if result[0]!=HTTPRequest.RESULT_SUCCESS or result[1]!=200: return null
	var image = Image.new()
	if image.load_png_from_buffer(result[3])!=OK or image.get_width()>1024 or image.get_height()>1024: return null
	var texture = ImageTexture.create_from_image(image)
	if portraits.size()>=48: portraits.erase(portraits.keys()[0])
	portraits[path] = texture; return texture
