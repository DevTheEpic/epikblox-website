#include "../renderer/math.hpp"
#include <cassert>
#include <iostream>
int main(){auto vp=perspective(1.2f,1.6f,.1f,100)*look({0,0,0},{0,0,-1});Frustum f(vp);assert(f.visible({0,0,-5},1));assert(!f.visible({0,0,5},1));assert(!f.visible({100,0,-5},1));assert(!f.visible({0,0,-200},1));assert(f.visible({0,0,-100},2));auto m=transform({2,3,4},{3,4,5},0,0,0,1);assert(m.v[0]==3&&m.v[5]==4&&m.v[10]==5&&m.v[12]==2&&m.v[13]==3&&m.v[14]==4);auto n=unit(V3{1,0,1});assert(std::abs(length(n)-1)<.0001);std::cout<<"7 transform, frustum and normalization checks passed\n";}
