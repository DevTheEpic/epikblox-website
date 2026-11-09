    ps_3_0
    def c1, -9.99999982e-015, 10000000, 2, -1
    def c2, 0.340000004, 0.5, 0, 0
    dcl_texcoord v0.xy
    dcl_texcoord1 v1.xyz
    dcl_texcoord2 v2.xyz
    dcl_2d s0
    dsx r0.xy, v0
    dsy r0.zw, v0.xyxy
    dsx r1.xyz, v1.yzxw
    nrm r2.xyz, v2
    mul r3.xyz, r1, r2.zxyw
    mad r1.xyz, r2.yzxw, r1.yzxw, -r3
    mul r3.xyz, r0.z, r1
    mul r1.xyz, r0.w, r1
    dsy r4.xyz, v1.zxyw
    mul r5.xyz, r2.yzxw, r4
    mad r4.xyz, r4.zxyw, r2.zxyw, -r5
    mad r0.xzw, r4.xyyz, r0.x, r3.xyyz
    mad r1.xyz, r4, r0.y, r1
    dp3 r0.y, r0.xzww, r0.xzww
    add r1.w, r0.y, c1.x
    rsq r0.y, r0.y
    cmp r0.y, r1.w, r0.y, c1.y
    mul r0.xyz, r0.y, r0.xzww
    texld r3, v0, s0
    mad r3.xyz, r3, c1.z, c1.w
    mul r0.xyz, r0, r3.x
    mad r0.xyz, r2, r3.z, r0
    dp3_sat r0.w, r2, c0
    dp3 r1.w, r1, r1
    add r2.x, r1.w, c1.x
    rsq r1.w, r1.w
    cmp r1.w, r2.x, r1.w, c1.y
    mul r1.xyz, r1.w, r1
    mad r0.xyz, r1, r3.y, r0
    nrm r1.xyz, r0
    dp3_sat r0.x, r1, c0
    add r0.x, -r0.w, r0.x
    mul r0.x, r0.x, c0.w
    mad oC0.xyz, r0.x, c2.x, c2.y
    mov oC0.w, -c1.w
