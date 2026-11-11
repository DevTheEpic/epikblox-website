// Classic Studio's second surface pass. The base pass supplies plastic color and lighting.
float4x4 worldViewProjection : register(c0);
float4x4 world : register(c4);
struct Vertex { float4 position : POSITION; float3 normal : NORMAL; float2 uv : TEXCOORD0; };
struct Surface { float4 position : POSITION; float2 uv : TEXCOORD0; float3 worldPos : TEXCOORD1; float3 normal : TEXCOORD2; };
Surface vertexMain(Vertex v) {
    Surface o;
    o.position = mul(worldViewProjection,v.position);
    o.position.z -= o.position.w * (2.0 / 16777216.0);
    o.worldPos = mul((float3x3)world,v.position.xyz);
    o.normal = mul((float3x3)world,v.normal);
    o.uv = v.uv;
    return o;
}

sampler2D surfaceNormals : register(s0);
float4 sunlight : register(c0);
float4 pixelMain(Surface f) : COLOR {
    float3 N = normalize(f.normal);
    float3 dx = ddx(f.worldPos), dy = ddy(f.worldPos);
    float2 du = ddx(f.uv), dv = ddy(f.uv);
    float3 across = cross(dy,N), along = cross(N,dx);
    float3 T = across * du.x + along * dv.x;
    float3 B = across * du.y + along * dv.y;
    T *= rsqrt(max(dot(T,T),1e-14));
    B *= rsqrt(max(dot(B,B),1e-14));
    float3 map = tex2D(surfaceNormals,f.uv).rgb * 2 - 1;
    float3 bumped = normalize(N * map.z + T * map.x + B * map.y);
    float delta = saturate(dot(bumped,sunlight.xyz)) - saturate(dot(N,sunlight.xyz));
    // DESTCOLOR + SRCCOLOR blend multiplies the existing surface by twice this value.
    float footprint = max(length(dx), length(dy));
    float coverage = 1.0 - smoothstep(0.12, 0.75, footprint);
    float light = 0.5 + 0.34 * sunlight.w * delta * coverage;
    return float4(light,light,light,1);
}
