#ifndef EPIKBLOX_CLASSIC_SURFACE_LIGHTING_H
#define EPIKBLOX_CLASSIC_SURFACE_LIGHTING_H

#include <OgreDataStream.h>
#include <OgreImage.h>
#include <OgreLogManager.h>
#include <OgrePass.h>
#include <OgreTechnique.h>
#include <OgreTextureManager.h>
#include <OgreTextureUnitState.h>
#include <fstream>

namespace {
Ogre::TexturePtr classicGlossTexture(const std::string& file)
{
	Ogre::TextureManager& textures = Ogre::TextureManager::getSingleton();
	Ogre::TexturePtr texture = textures.getByName(file);
	if (texture.isNull()) {
		std::ifstream input(file.c_str(), std::ios::binary);
		if (!input) return texture;
		Ogre::DataStreamPtr stream(new Ogre::FileStreamDataStream(&input, false));
		Ogre::Image image;
		image.load(stream, "png");
		texture = textures.create(file, "General");
		texture->loadImage(image);
	}
	return texture;
}

void addClassicGloss(Ogre::Technique* technique, const std::string& base, float transparency)
{
	if (transparency > 0 || base.size() < 4 || _stricmp(base.c_str() + base.size() - 4, ".png") != 0) return;
	const std::string::size_type slash = base.find_last_of("/\\");
	const std::string name = slash == std::string::npos ? base : base.substr(slash + 1);
	if (_stricmp(name.c_str(), "Surfaces.png") == 0 || _stricmp(name.c_str(), "SurfacesStrip.png") == 0) return;
	unsigned short oldPasses = technique->getNumPasses();
	try {
		Ogre::TexturePtr mask = classicGlossTexture(base + ".gloss.png");
		if (mask.isNull()) return;
		Ogre::Pass* shine = technique->createPass();
		shine->setAmbient(0, 0, 0);
		shine->setDiffuse(0, 0, 0, 1);
		shine->setSpecular(.49f, .49f, .49f, 1);
		shine->setShininess(38);
		shine->setDepthWriteEnabled(false);
		shine->setSceneBlending(Ogre::SBF_SOURCE_ALPHA, Ogre::SBF_ONE);
		Ogre::TextureUnitState* unit = shine->createTextureUnitState(mask->getName());
		unit->setAlphaOperation(Ogre::LBX_SOURCE1, Ogre::LBS_TEXTURE);
		unit->setTextureFiltering(Ogre::FO_LINEAR, Ogre::FO_LINEAR, Ogre::FO_LINEAR);
	} catch (const std::exception& error) {
		while (technique->getNumPasses() > oldPasses) technique->removePass(technique->getNumPasses() - 1);
		Ogre::LogManager::getSingleton().logMessage(std::string("Epikblox surface lighting: ") + error.what());
	}
}
}
#endif
