shader_type sky;
uniform sampler2D day_atlas : source_color, filter_linear, repeat_disable;
uniform sampler2D night_atlas : source_color, filter_linear, repeat_disable;
uniform float night_amount : hint_range(0.0,1.0) = 0.0;
vec2 cross_uv(vec3 d){
	vec3 a=abs(d); vec2 f; vec2 cell;
	if(a.x>=a.y && a.x>=a.z){if(d.x>0.0){f=vec2(-d.z,-d.y)/a.x;cell=vec2(3.0,1.0);}else{f=vec2(d.z,-d.y)/a.x;cell=vec2(1.0,1.0);}}
	else if(a.y>=a.z){if(d.y>0.0){f=vec2(d.x,d.z)/a.y;cell=vec2(2.0,0.0);}else{f=vec2(d.x,-d.z)/a.y;cell=vec2(2.0,2.0);}}
	else {if(d.z>0.0){f=vec2(d.x,-d.y)/a.z;cell=vec2(2.0,1.0);}else{f=vec2(-d.x,-d.y)/a.z;cell=vec2(0.0,1.0);}}
	return (cell+clamp(f*0.5+0.5,vec2(0.002),vec2(0.998)))/vec2(4.0,3.0);
}
void sky(){
	vec2 uv=cross_uv(normalize(EYEDIR));
	vec3 day=texture(day_atlas,uv).rgb;
	vec3 night=texture(night_atlas,uv).rgb;
	float sun=smoothstep(0.9955,0.996,dot(normalize(EYEDIR),normalize(vec3(-0.5,0.69,0.45))));
	COLOR=mix(mix(day,vec3(1.0,0.93,0.73),sun),night,night_amount);
}
