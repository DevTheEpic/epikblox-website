shader_type spatial;
render_mode blend_mix, depth_draw_always;
uniform sampler2D water_texture : source_color, filter_linear_mipmap, repeat_enable;
void vertex(){VERTEX.y += sin(VERTEX.x * 0.1 + TIME) * 0.08 + cos(VERTEX.z * 0.13 + TIME * 0.7) * 0.06;}
void fragment(){ALBEDO=texture(water_texture,UV+vec2(TIME*0.007,TIME*0.004)).rgb;ROUGHNESS=0.7;SPECULAR=0.25;ALPHA=0.72;}
