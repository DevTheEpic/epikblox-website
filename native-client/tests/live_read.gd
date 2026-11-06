extends SceneTree
func _initialize(): call_deferred("run")
func run():
	var api = EpikAPI.new(); root.add_child(api)
	for path in ["/api/me","/api/community-games"]:
		var response = await api.call_api(path)
		print(JSON.stringify({"path":path,"status":response.get("status",0),"ok":response.get("ok",false),"count":response.get("games",[]).size(),"loggedIn":response.get("loggedIn",false),"error":response.get("error","")}))
	var ticket = await api.call_api("/api/multiplayer-ticket?game=crossroads",HTTPClient.METHOD_POST,"{}")
	print(JSON.stringify({"path":"unauthenticated ticket","status":ticket.get("status",0),"token_issued":ticket.has("token"),"error":ticket.get("error","")}))
	api.queue_free(); await process_frame; quit()
