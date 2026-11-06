shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;
uniform sampler2D atlas : filter_linear_mipmap_anisotropic, repeat_enable;
uniform bool studded = true;
varying vec3 local_position;
varying vec3 local_normal;
void vertex(){
	local_position = VERTEX * vec3(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[1].xyz), length(MODEL_MATRIX[2].xyz));
	local_normal = NORMAL;
}
void fragment(){
	vec3 tint = COLOR.rgb;
	if(studded && abs(local_normal.y) > 0.9){
		vec2 uv = vec2(fract(local_position.x / 2.0 + 0.5),fract(local_position.z / 4.0 + 0.5));
		float band = local_normal.y > 0.0 ? 0.0 : 0.1;
		vec2 strip = vec2(uv.x, band + uv.y * 0.1);
		tint *= texture(atlas,strip).rgb * 2.0;
		NORMAL_MAP = texture(atlas,strip + vec2(0.0,0.5)).rgb;
	}
	ALBEDO = clamp(tint,vec3(0.0),vec3(1.0));
	ROUGHNESS = 0.88;
	SPECULAR = 0.2;
}
