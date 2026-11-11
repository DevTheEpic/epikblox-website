#include "FileMesh.h"

#include "util/ContentProvider.h"
#include "util/ClassicMeshFile.h"

#include <vector>

namespace RBX {
namespace View {

// FUNCTION: WEBSERVICE 0x1018a8f0
// STUB: ROBLOX 0x00494bd0
bool FileMesh::loadFromMeshFile(const G3D::Vector3& scale, const MeshId meshFile)
{
	try {
		std::string filename;
		if (!ContentProvider::singleton().requestContentFile(meshFile, filename, ".mesh")) {
			return false;
		}

		LevelRef level = new Level(G3D::RenderDevice::TRIANGLES);
		levels.append(level);

		std::vector<unsigned int> verts;

		ClassicMeshFile file(filename);
		if (!file.faceCount()) return false;
		for (int i = 0; i < file.faceCount(); ++i) {
			for (int v = 0; v < 3; ++v) {
				G3D::Vector3 position, normal;
				G3D::Vector2 uv;
				if (!file.readVertex(position, normal, uv)) return false;
				verts.push_back(allocVertex(scale * position, normal, uv, true));
			}

			level->indexArray.append(allocVertex(verts[0], 1), allocVertex(verts[1], 1), allocVertex(verts[2], 1));

			for (int j = 0; j < 3; j++) {
				freeVertex(verts[j]);
			}
			verts.clear();
		}

	}
	catch (...) {
		return false;
	}

	return true;
}

// FUNCTION: WEBSERVICE 0x1018ad50
// FUNCTION: ROBLOX 0x00495030
G3D::ReferenceCountedPointer<Render::Mesh> FileMesh::create(const G3D::Vector3& scale, const MeshId meshFile)
{
	FileMesh* mesh = new FileMesh();
	G3D::ReferenceCountedPointer<Render::Mesh> result = mesh;

	if (!mesh->loadFromMeshFile(scale, meshFile)) {
		return NULL;
	}

	return result;
}

} // namespace View
} // namespace RBX
