    vs_3_0
    def c7, 1.1920929e-007, 0, 0, 0
    dcl_position v0
    dcl_normal v1
    dcl_texcoord v2
    dcl_position o0
    dcl_texcoord o1.xy
    dcl_texcoord1 o2.xyz
    dcl_texcoord2 o3.xyz
    mul r0, c1, v0.y
    mad r0, c0, v0.x, r0
    mad r0, c2, v0.z, r0
    mad r0, c3, v0.w, r0
    mad o0.z, r0.w, -c7.x, r0.z
    mov o0.xyw, r0
    mul r0.xyz, c5, v0.y
    mad r0.xyz, c4, v0.x, r0
    mad o2.xyz, c6, v0.z, r0
    mul r0.xyz, c5, v1.y
    mad r0.xyz, c4, v1.x, r0
    mad o3.xyz, c6, v1.z, r0
    mov o1.xy, v2
