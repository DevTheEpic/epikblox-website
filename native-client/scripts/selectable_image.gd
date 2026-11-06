extends TextureRect
class_name EpikSelectableImage
func _ready() -> void:
	focus_mode = Control.FOCUS_ALL
	focus_entered.connect(queue_redraw); focus_exited.connect(queue_redraw)
	gui_input.connect(func(event):
		if event is InputEventMouseButton and event.button_index==MOUSE_BUTTON_LEFT and event.pressed: grab_focus(); accept_event())
func _draw() -> void:
	if has_focus(): draw_rect(Rect2(Vector2.ZERO,size),Color("73b6ff"),false,2)
