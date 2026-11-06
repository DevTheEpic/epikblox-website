extends MarginContainer
class_name EpikLeaderboard
# Presentation only: membership is taken from authoritative server messages.
var rows: VBoxContainer
var signature = ""
func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
	offset_left = -280; offset_right = -16; offset_top = 16; offset_bottom = 16
	mouse_filter = Control.MOUSE_FILTER_PASS
	var scroll = ScrollContainer.new(); scroll.custom_minimum_size = Vector2(264,0)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER
	add_child(scroll)
	rows = VBoxContainer.new(); rows.size_flags_horizontal = Control.SIZE_EXPAND_FILL; rows.add_theme_constant_override("separation",2); scroll.add_child(rows)
func set_roster(roster: Dictionary,own_id: String) -> void:
	var entries = roster.values(); entries.sort_custom(func(a,b): return str(a.name).naturalnocasecmp_to(str(b.name))<0)
	var next = JSON.stringify(entries)
	if next==signature: return
	signature = next
	for child in rows.get_children(): rows.remove_child(child); child.queue_free()
	for entry in entries:
		var panel = PanelContainer.new(); var style = StyleBoxFlat.new()
		style.bg_color = Color(0.06,0.06,0.07,0.66); style.content_margin_left = 18; style.content_margin_right = 12; style.content_margin_top = 10; style.content_margin_bottom = 10
		style.border_width_bottom = 1; style.border_color = Color(1,1,1,0.1)
		panel.add_theme_stylebox_override("panel",style); rows.add_child(panel)
		var label = Label.new(); label.text = str(entry.name); label.tooltip_text = label.text
		label.add_theme_color_override("font_color",Color.WHITE); label.add_theme_color_override("font_shadow_color",Color(0,0,0,0.6)); label.add_theme_constant_override("shadow_offset_y",1)
		label.add_theme_font_size_override("font_size",20); label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS; label.custom_minimum_size.x = 220
		if str(entry.id)==own_id: label.add_theme_font_override("font",load("res://assets/fonts/Bold.ttf"))
		panel.add_child(label)
	get_child(0).custom_minimum_size.y = minf(entries.size()*47, minf(420,get_viewport_rect().size.y*0.45))
