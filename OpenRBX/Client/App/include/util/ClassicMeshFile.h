#ifndef UTIL_CLASSIC_MESH_FILE_H
#define UTIL_CLASSIC_MESH_FILE_H

#include <G3D/Vector2.h>
#include <G3D/Vector3.h>
#include <cstdio>
#include <cstring>
#include <string>

namespace RBX {

class ClassicMeshFile
{
    FILE* file;
    int faces;
    ClassicMeshFile(const ClassicMeshFile&);
    ClassicMeshFile& operator=(const ClassicMeshFile&);
public:
    explicit ClassicMeshFile(const std::string& path) : file(fopen(path.c_str(),"r")), faces(0)
    {
        char header[20];
        int count = 0;
        if (file && fgets(header,sizeof(header),file) && strcmp(header,"version 1.00\n")==0 &&
            fscanf(file,"%d",&count)==1 && count>0) faces=count;
    }
    ~ClassicMeshFile() { if (file) fclose(file); }
    int faceCount() const { return faces; }
    bool readVertex(G3D::Vector3& position, G3D::Vector3& normal, G3D::Vector2& uv)
    {
        float x,y,z,u,v,w;
        if (!faces || fscanf(file," [%f,%f,%f][%f,%f,%f][%f,%f,%f]",
                &x,&y,&z,&normal.x,&normal.y,&normal.z,&u,&v,&w)!=9) return false;
        position = G3D::Vector3(x*.5f,y*.5f,z*.5f);
        uv = G3D::Vector2(u,1-v);
        return true;
    }
};

}

#endif
