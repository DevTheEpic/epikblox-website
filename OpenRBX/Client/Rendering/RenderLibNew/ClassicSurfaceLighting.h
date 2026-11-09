#ifndef EPIKBLOX_CLASSIC_SURFACE_LIGHTING_H
#define EPIKBLOX_CLASSIC_SURFACE_LIGHTING_H

#include <OgreDataStream.h>
#include <OgreGpuProgramManager.h>
#include <OgreImage.h>
#include <OgreLogManager.h>
#include <OgrePass.h>
#include <OgreTechnique.h>
#include <OgreTextureManager.h>
#include <OgreTextureUnitState.h>
#include <fstream>
#include <sstream>

namespace {
Ogre::GpuProgramParametersSharedPtr studSun;
void updateStudSun(const G3D::Vector3& direction, const G3D::Color3& color)
{
	if (!studSun.isNull()) {
		const G3D::Vector3 sun=direction.direction();
		float brightness=std::min(1.f,std::max(color.r,std::max(color.g,color.b)));
		studSun->setConstant(0,Ogre::Vector4(sun.x,sun.y,sun.z,brightness));
	}
}

Ogre::GpuProgramPtr classicStudProgram(const char* syntax,Ogre::GpuProgramType type)
{
	std::string file=RBX::ContentProvider::singleton().getAssetFile(std::string("shaders/")+syntax+".asm");
	std::ifstream input(file.c_str());
	std::ostringstream code;code<<input.rdbuf();
	std::string name=std::string("EpikbloxStud-")+syntax;
	Ogre::GpuProgramPtr program=Ogre::GpuProgramManager::getSingleton().getByName(name);
	if (program.isNull()) program=Ogre::GpuProgramManager::getSingleton().createProgramFromString(name,"General",code.str(),type,syntax);
	program->load();
	return program;
}

Ogre::TexturePtr classicLightTexture(const std::string& file)
{
	Ogre::TextureManager& textures=Ogre::TextureManager::getSingleton();
	Ogre::TexturePtr texture=textures.getByName(file);
	if (texture.isNull()) {
		std::ifstream input(file.c_str(),std::ios::binary);
		if (!input) return texture;
		Ogre::DataStreamPtr stream(new Ogre::FileStreamDataStream(&input,false));
		Ogre::Image image;image.load(stream,"png");
		texture=textures.create(file,"General");texture->loadImage(image);
	}
	return texture;
}

void addClassicLighting(Ogre::Technique* technique,const std::string& base,float transparency,const G3D::Vector3& sun,const G3D::Color3& sunlight)
{
	if (base.empty() || transparency>0) return;
	std::string::size_type slash=base.find_last_of("/\\");
	std::string name=base.substr(slash==std::string::npos?0:slash+1);
	bool strip=_stricmp(name.c_str(),"SurfacesStrip.png")==0;
	bool surface=strip || _stricmp(name.c_str(),"Surfaces.png")==0;
	unsigned short oldPasses=technique->getNumPasses();
	try {
		if (surface) {
			Ogre::GpuProgramManager& gpu=Ogre::GpuProgramManager::getSingleton();
			if (!gpu.isSyntaxSupported("vs_3_0") || !gpu.isSyntaxSupported("ps_3_0")) return;
			Ogre::GpuProgramPtr vertex=classicStudProgram("vs_3_0",Ogre::GPT_VERTEX_PROGRAM);
			Ogre::GpuProgramPtr pixel=classicStudProgram("ps_3_0",Ogre::GPT_FRAGMENT_PROGRAM);
			if (!vertex->isSupported() || !pixel->isSupported() || vertex->hasCompileError() || pixel->hasCompileError()) return;
			std::string normals=RBX::ContentProvider::singleton().getAssetFile(strip?"shaders/StudStripNormals.png":"shaders/SurfacesNormals.png");
			Ogre::TexturePtr map=classicLightTexture(normals);
			if (map.isNull()) return;
			Ogre::Pass* relief=technique->createPass();
			relief->setLightingEnabled(false);
			relief->setDepthWriteEnabled(false);
			relief->setSceneBlending(Ogre::SBF_DEST_COLOUR,Ogre::SBF_SOURCE_COLOUR);
			relief->setVertexProgram(vertex->getName());
			Ogre::GpuProgramParametersSharedPtr transform=relief->getVertexProgramParameters();
			transform->setTransposeMatrices(true);
			transform->setAutoConstant(0,Ogre::GpuProgramParameters::ACT_WORLDVIEWPROJ_MATRIX);
			transform->setAutoConstant(4,Ogre::GpuProgramParameters::ACT_WORLD_MATRIX);
			relief->setFragmentProgram(pixel->getName());
			if (studSun.isNull()) studSun=pixel->createParameters();
			updateStudSun(sun,sunlight);
			relief->setFragmentProgramParameters(studSun);
			Ogre::TextureUnitState* unit=relief->createTextureUnitState(map->getName());
			unit->setTextureFiltering(Ogre::FO_LINEAR,Ogre::FO_LINEAR,Ogre::FO_LINEAR);
			unit->setTextureAddressingMode(Ogre::TextureUnitState::TAM_WRAP);
		} else {
			// The alpha channel is zero over clothes/ink, one over exposed plastic.
			if (name.size()<4 || _stricmp(name.c_str()+name.size()-4,".png")!=0) return;
			Ogre::TexturePtr mask=classicLightTexture(base+".gloss.png");
			if (mask.isNull()) return;
			Ogre::Pass* shine=technique->createPass();
			shine->setAmbient(0,0,0);
			shine->setDiffuse(0,0,0,1);
			shine->setSpecular(.49f,.49f,.49f,1);
			shine->setShininess(38);
			shine->setDepthWriteEnabled(false);
			shine->setSceneBlending(Ogre::SBF_SOURCE_ALPHA,Ogre::SBF_ONE);
			Ogre::TextureUnitState* unit=shine->createTextureUnitState(mask->getName());
			unit->setAlphaOperation(Ogre::LBX_SOURCE1,Ogre::LBS_TEXTURE);
			unit->setTextureFiltering(Ogre::FO_LINEAR,Ogre::FO_LINEAR,Ogre::FO_LINEAR);
		}
	} catch (const std::exception& error) {
		while (technique->getNumPasses()>oldPasses) technique->removePass(technique->getNumPasses()-1);
		Ogre::LogManager::getSingleton().logMessage(std::string("Epikblox surface lighting: ")+error.what());
	}
}
}
#endif
