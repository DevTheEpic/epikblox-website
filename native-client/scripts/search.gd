extends VBoxContainer
class_name EpikSearch
signal game_selected(game: Dictionary)
signal player_selected(player: Dictionary)
var api: EpikAPI
var input: LineEdit
var panel: PanelContainer
var results: VBoxContainer
var timer: Timer
var revision = 0
func _ready() -> void:
	custom_minimum_size.x = 380; size_flags_horizontal = Control.SIZE_EXPAND_FILL; z_index = 20
	input = LineEdit.new(); input.placeholder_text = "Search players and games"; input.max_length = 80; input.context_menu_enabled = false; add_child(input)
	panel = PanelContainer.new(); panel.position = Vector2(0,53); panel.custom_minimum_size = Vector2(440,0); panel.hide(); add_child(panel); panel.set_as_top_level(true)
	var style = StyleBoxFlat.new(); style.bg_color = Color("161616"); style.border_color = Color("4a4a4a"); style.set_border_width_all(1); style.set_corner_radius_all(6)
	style.content_margin_left = 10; style.content_margin_right = 10; style.content_margin_top = 10; style.content_margin_bottom = 10; panel.add_theme_stylebox_override("panel",style)
	var scroll = ScrollContainer.new(); scroll.custom_minimum_size = Vector2(420,390); scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED; scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER; panel.add_child(scroll)
	results = VBoxContainer.new(); results.size_flags_horizontal = Control.SIZE_EXPAND_FILL; scroll.add_child(results)
	timer = Timer.new(); timer.one_shot = true; timer.wait_time = 0.22; timer.timeout.connect(_query); add_child(timer)
	input.text_changed.connect(func(_value): revision+=1; timer.start(); if input.text.strip_edges().length()<2: panel.hide())
	input.text_submitted.connect(func(_value): timer.stop(); _query())
	input.gui_input.connect(func(event):
		if event is InputEventKey and event.pressed and event.keycode==KEY_ESCAPE: panel.hide(); input.release_focus(); accept_event())
func _process(_dt: float) -> void:
	if panel.visible:
		panel.global_position = Vector2(clampf(input.global_position.x,8,maxf(8,get_viewport_rect().size.x-460)),input.global_position.y+input.size.y+8)
func _input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and panel.visible:
		if not panel.get_global_rect().has_point(event.position) and not input.get_global_rect().has_point(event.position): panel.hide()
func _clear() -> void:
	for child in results.get_children(): results.remove_child(child); child.queue_free()
func _text(value: String) -> void:
	var label = Label.new(); label.text = value; label.add_theme_color_override("font_color",Color("bcbcbc")); label.add_theme_font_size_override("font_size",17); results.add_child(label)
func _query() -> void:
	var q = input.text.strip_edges(); revision+=1; var run = revision
	if q.length()<2: panel.hide(); return
	_clear(); _text("Searching…"); panel.show()
	var response = await api.call_api("/api/search?q="+q.uri_encode())
	if not is_inside_tree() or run!=revision: return
	_clear()
	if not response.get("ok",false): _text("Search could not load. Press Enter to retry."); return
	_text("PLAYERS")
	if response.get("players",[]).is_empty(): _text("No matching players.")
	for person in response.get("players",[]):
		var row = HBoxContainer.new(); results.add_child(row)
		var portrait = EpikSelectableImage.new(); portrait.custom_minimum_size = Vector2(42,42); portrait.expand_mode = TextureRect.EXPAND_IGNORE_SIZE; portrait.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED; row.add_child(portrait)
		var button = Button.new(); button.text = str(person.username); button.alignment = HORIZONTAL_ALIGNMENT_LEFT; button.flat = true; button.size_flags_horizontal = Control.SIZE_EXPAND_FILL; button.add_theme_color_override("font_color",Color.WHITE); row.add_child(button)
		button.pressed.connect(func(): panel.hide(); player_selected.emit(person))
		_portrait(portrait,str(person.headshot),run)
	_text("GAMES")
	if response.get("games",[]).is_empty(): _text("No matching games.")
	for game in response.get("games",[]):
		var button = Button.new(); button.text = str(game.name); button.alignment = HORIZONTAL_ALIGNMENT_LEFT; button.flat = true; button.add_theme_color_override("font_color",Color.WHITE); results.add_child(button)
		button.pressed.connect(func(): panel.hide(); game_selected.emit(game))
	if response.get("partial",false): _text("Some results are unavailable. Try again shortly.")
func _portrait(target: TextureRect,path: String,run: int) -> void:
	var texture = await api.portrait(path)
	if is_instance_valid(target) and run==revision and texture: target.texture = texture
