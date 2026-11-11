#include "util/ContentProvider.h"

#include "compat.h"
#include "decomp.h"
#include "util/FileSystem.h"
#include "util/ClassicAssetDownload.h"
#include "util/Http.h"
#include "util/StandardOut.h"
#include "v8xml/SerializerV2.h"
#include "v8xml/XmlElement.h"
#include "v8xml/XmlSerializer.h"

#include <G3D/format.h>
#include <algorithm>
#include <atlpath.h>
#include <atlstr.h>
#include <boost/bind.hpp>
#include <boost/iostreams/copy.hpp>
#include <fstream>
#include <istream>
#include <shlobj.h>
#include <sstream>
#include <stdexcept>
#include <string>
#include <wincrypt.h>

namespace RBX {

// SIZE 0x28
class MD5HasherImpl : public MD5Hasher
{
	HCRYPTPROV hProv;   // 0x04
	HCRYPTHASH hHash;   // 0x08
	std::string result; // 0x0c

public:
	MD5HasherImpl();
	~MD5HasherImpl();

	virtual void addData(std::istream& data);
	virtual void addData(const std::string& data);
	virtual void addData(const char* data, unsigned int nBytes);
	virtual std::string toString();
	virtual const char* c_str();
};

DECOMP_SIZE_ASSERT(MD5HasherImpl, 0x28)

// FUNCTION: WEBSERVICE 0x1004f2a0
// FUNCTION: ROBLOX 0x0057d4a0
bool ContentProvider::isHttpUrl(const std::string& s)
{
	if (s.find("http://", 0, 7) == 0) {
		return true;
	}
	if (s.find("https://", 0, 8) == 0) {
		return true;
	}
	return false;
}

// FUNCTION: WEBSERVICE 0x1004f2e0
// FUNCTION: ROBLOX 0x0057d4e0
std::string ContentProvider::assetFolder() const
{
	return assetFolderPath;
}

// FUNCTION: WEBSERVICE 0x1004f310
// FUNCTION: ROBLOX 0x0057d510
bool operator<(const ContentId& a, const ContentId& b)
{
	return a.toString() < b.toString();
}

// FUNCTION: WEBSERVICE 0x1004f320
// FUNCTION: ROBLOX 0x0057d520
bool operator!=(const ContentId& a, const ContentId& b)
{
	return a.toString() != b.toString();
}

// FUNCTION: WEBSERVICE 0x1004f330
// FUNCTION: ROBLOX 0x0057d530
bool operator==(const ContentId& a, const ContentId& b)
{
	return a.toString() == b.toString();
}

// STUB: ROBLOX 0x0057d540
ContentId ContentId::fromFile(const std::string& filePath)
{
	if (filePath.find("file://") == 0) {
		return ContentId(filePath);
	}

	return ContentId(std::string("file://") + filePath);
}

// FUNCTION: WEBSERVICE 0x1004f340
// FUNCTION: ROBLOX 0x0057d610
ContentId ContentId::fromAssets(const std::string& filePath)
{
	std::string header("rbxasset://");
	return ContentId(header + filePath);
}

// FUNCTION: WEBSERVICE 0x1004f3f0
// FUNCTION: ROBLOX 0x0057d850
std::string MD5Hasher::convertToLegacyHash(std::string hash)
{
	std::string result;
	for (int i = 0; i < 32; i += 2) {
		if (hash[i] != '0') {
			result += hash[i];
		}
		result += hash[i + 1];
	}
	return result;
}

// FUNCTION: WEBSERVICE 0x1004f980
// FUNCTION: ROBLOX 0x0057da30
MD5HasherImpl::MD5HasherImpl() : hProv(0), hHash(0)
{
	if (!CryptAcquireContext(&hProv, NULL, NULL, PROV_RSA_FULL, CRYPT_VERIFYCONTEXT)) {
		StandardOut::singleton()->print(
			MESSAGE_ERROR, "Error during CryptAcquireContext. GetLastError = %d", GetLastError()
		);
	}

	if (!CryptCreateHash(hProv, CALG_MD5, 0, 0, &hHash)) {
		StandardOut::singleton()->print(
			MESSAGE_ERROR, "Error during CryptCreateHash. GetLastError = %d", GetLastError()
		);
	}
}

// FUNCTION: WEBSERVICE 0x1004fae0
// FUNCTION: ROBLOX 0x0057db90
void MD5HasherImpl::addData(std::istream& data)
{
	char buffer[1024];
	data.clear();
	data.seekg(0, std::ios_base::beg);

	do {
		data.read(buffer, 1024);
		addData(buffer, data.gcount());
	} while (data.gcount() > 0);
}

// FUNCTION: WEBSERVICE 0x1004fb50
// FUNCTION: ROBLOX 0x0057dc00
std::string MD5HasherImpl::toString()
{
	c_str();
	return result;
}

// FUNCTION: WEBSERVICE 0x1004fb80
// FUNCTION: ROBLOX 0x0057dc30
void MD5HasherImpl::addData(const std::string& data)
{
	if (!CryptHashData(hHash, (const BYTE*) data.c_str(), data.size(), 0)) {
		StandardOut::singleton()->print(MESSAGE_ERROR, "Error during CryptHashData. GetLastError = %d", GetLastError());
	}
}

// FUNCTION: WEBSERVICE 0x1004fc40
// FUNCTION: ROBLOX 0x0057dcf0
void MD5HasherImpl::addData(const char* data, unsigned int nBytes)
{
	if (!CryptHashData(hHash, (const BYTE*) data, nBytes, 0)) {
		StandardOut::singleton()->print(MESSAGE_ERROR, "Error during CryptHashData. GetLastError = %d", GetLastError());
	}
}

// FUNCTION: WEBSERVICE 0x1004fcf0
// FUNCTION: ROBLOX 0x0057dda0
MD5Hasher* MD5Hasher::create()
{
	return new MD5HasherImpl();
}

// FUNCTION: WEBSERVICE 0x100506d0
bool ContentProvider::isRequestQueueEmpty()
{
	boost::mutex::scoped_lock lock(requestSync);
	return requestQueue.empty();
}

// FUNCTION: WEBSERVICE 0x10050bd0
// FUNCTION: ROBLOX 0x0057ea50
const char* MD5HasherImpl::c_str()
{
	if (result.size() == 0) {
		DWORD hashLength;
		DWORD foo = sizeof(DWORD);
		if (!CryptGetHashParam(hHash, HP_HASHSIZE, (BYTE*) &hashLength, &foo, 0)) {
			StandardOut::singleton()->print(
				MESSAGE_ERROR, "Error during CryptGetHashParam. GetLastError = %d", GetLastError()
			);
		}

		BYTE* hash = new BYTE[hashLength];
		if (!CryptGetHashParam(hHash, HP_HASHVAL, hash, &hashLength, 0)) {
			StandardOut::singleton()->print(
				MESSAGE_ERROR, "Error during CryptGetHashParam. GetLastError = %d", GetLastError()
			);
		}

		for (DWORD i = 0; i < hashLength; i++) {
			CString s;
			s.Format("%02x", hash[i]);
			result += s;
		}

		delete[] hash;
	}

	return result.c_str();
}

// FUNCTION: WEBSERVICE 0x10051c30
// FUNCTION: ROBLOX 0x0057f6c0
ContentProvider::FailedUrl::FailedUrl(const char* url)
	: url(url), expiration(boost::posix_time::second_clock::local_time() + boost::posix_time::minutes(5))
{
}

// FUNCTION: WEBSERVICE 0x10051cd0
// FUNCTION: ROBLOX 0x0057f760
bool ContentProvider::isUrlBad(const char* url)
{
	boost::mutex::scoped_lock lock(requestSync);
	std::list<FailedUrl>::iterator end = failedUrls.end();
	for (std::list<FailedUrl>::iterator iter = failedUrls.begin(); iter != end; ++iter) {
		if (iter->expired()) {
			failedUrls.erase(iter, end);
			break;
		}
		if (iter->url == url) {
			return true;
		}
	}
	return false;
}

// FUNCTION: WEBSERVICE 0x10051e00
// FUNCTION: ROBLOX 0x0057f890
static CPath getLocalCachePath(bool createPath)
{
	CPath result;
	if (createPath) {
		static std::string s = FileSystem::getCacheDirectory(true);
		result.m_strPath = s.c_str();
	}
	else {
		static std::string s = FileSystem::getCacheDirectory(false);
		result.m_strPath = s.c_str();
	}
	return result;
}

// FUNCTION: ROBLOX 0x0057f9c0
void ContentProvider::clearFileCache()
{
	CPath path = getLocalCachePath(false);

	if (path.m_strPath != "") {
		WIN32_FIND_DATA FindFileData;
		HANDLE hFind = FindFirstFile(path.m_strPath + "*.*", &FindFileData);

		if (hFind != INVALID_HANDLE_VALUE) {
			do {
				if (!(FindFileData.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) {
					DeleteFile(path.m_strPath + FindFileData.cFileName);
				}
			} while (FindNextFile(hFind, &FindFileData));
		}
	}
}

// FUNCTION: WEBSERVICE 0x10051f30
// FUNCTION: ROBLOX 0x0057fb10
ContentId ContentProvider::registerContent(std::istream& content, const Name& mimeType)
{
	ContentId id;
	{
		boost::scoped_ptr<MD5Hasher> hasher(MD5Hasher::create());
		hasher->addData(content);
		id = ContentId(hasher->toString(), mimeType);
	}
	CPath filePath = getLocalCachePath(true);
	filePath.Append(id.c_str());

	if (!filePath.FileExists()) {
		std::ofstream outStream(filePath, std::ios_base::out | std::ios_base::binary);

		content.clear();
		content.seekg(0, std::ios_base::beg);

		char buffer[1024];
		do {
			content.read(buffer, 1024);
			outStream.write(buffer, content.gcount());
		} while (content.gcount() > 0);
	}

	return id;
}

// FUNCTION: WEBSERVICE 0x10052130
// FUNCTION: ROBLOX 0x0057fd10
std::string ContentProvider::findHashFile(ContentId contentId)
{
	if (contentId.toString().size()!=32 || contentId.toString().find_first_not_of("0123456789abcdefABCDEF")!=std::string::npos) return "";
	CPath cachePath = getLocalCachePath(true);
	CPath filePath = cachePath;
	filePath.Append(contentId.c_str());

	if (!filePath.FileExists()) {
		return "";
	}
	return (LPCSTR) filePath;
}

// FUNCTION: WEBSERVICE 0x100525f0
// FUNCTION: ROBLOX 0x00580100
bool ContentProvider::registerFile(CachedContent* item)
{
	CachedContent temp;
	{
		boost::mutex::scoped_lock lock(contentCacheMutex);
		temp = *item;
	}

	if (!temp.filename) {
		std::istringstream ss(*temp.data);
		ContentId hash = registerContent(ss, Name::getNullName());
		std::string filename = findHashFile(hash);
		if (filename.empty()) {
			return false;
		}

		temp.filename.reset(new std::string(filename));

		boost::mutex::scoped_lock lock(contentCacheMutex);
		*item = temp;
	}

	return true;
}

// FUNCTION: WEBSERVICE 0x10052850
// FUNCTION: ROBLOX 0x00580360
void ContentProvider::clearContentCache()
{
	boost::mutex::scoped_lock lock(contentCacheMutex);
	contentCache.clear();
}

// FUNCTION: WEBSERVICE 0x100528d0
// FUNCTION: ROBLOX 0x005803e0
std::string ContentProvider::findFile(ContentId contentId)
{
	CPath filePath(contentId.c_str() + 7);

	if (!filePath.FileExists()) {
		return "";
	}
	return (LPCSTR) filePath;
}

// FUNCTION: WEBSERVICE 0x100529c0
// FUNCTION: ROBLOX 0x005804d0
std::string ContentProvider::findAsset(ContentId contentId)
{
	std::string name = contentId.c_str() + 11;
	std::replace(name.begin(),name.end(),'\\','/');
	while (name.find("//")!=std::string::npos) name.erase(name.find("//"),1);
	if (name.empty() || name[0]=='/' || name.find(':')!=std::string::npos || name.find("..")!=std::string::npos) return "";
	std::string base = assetFolderPath;
	static const std::string outfitPrefix("epik-outfits/");
	bool outfit=name.compare(0,outfitPrefix.size(),outfitPrefix)==0;
	if (outfit) {
		name.erase(0,outfitPrefix.size());
		if (name.empty() || name.find("..") != std::string::npos || name[0] == '/' ||
			name.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-/.") != std::string::npos) return "";
		char local[MAX_PATH];
		if (FAILED(SHGetFolderPath(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,local))) return "";
		base = std::string(local)+"\\Epikblox\\ClassicStudio\\avatars\\";
	}
	CPath filePath((base + name).c_str());

	if (filePath.FileExists()) return (LPCSTR)filePath;
	char media[MAX_PATH];
	DWORD length=GetEnvironmentVariableA("EPIKBLOX_STUDIO_MEDIA",media,MAX_PATH);
	if (!outfit && length && length<MAX_PATH) {
		CPath embedded((std::string(media)+"\\"+name).c_str());
		if (embedded.FileExists()) return (LPCSTR)embedded;
	}
	return "";
}

// FUNCTION: WEBSERVICE 0x10052ac0
// FUNCTION: ROBLOX 0x005805d0
void ContentProvider::setAssetFolder(const char* sPath)
{
	StandardOut::singleton()->print(MESSAGE_INFO, "setAssetFolder %s", sPath);

	CPath path(sPath);
	if (path.IsRelative()) {
		throw std::runtime_error(G3D::format("The path '%s' is a relative path", (LPCSTR) path));
	}

	if (!path.IsDirectory()) {
		throw std::runtime_error(G3D::format("The path '%s' does not exist", (LPCSTR) path));
	}

	path.AddBackslash();
	assetFolderPath = path;
}

// FUNCTION: WEBSERVICE 0x10052d90
// FUNCTION: ROBLOX 0x005808a0
worker_thread::work_result ContentProvider::processRequests()
{
	ContentId id;
	{
		boost::mutex::scoped_lock lock(requestSync);
		if (requestQueue.empty()) {
			return worker_thread::done;
		}
		id = requestQueue.front();
	}

	try {
        CachedContent result;
        if (id.isRegisteredAsset()) {
            const std::string digits = id.toString().substr(sizeof("epikbloxassetid://")-1);
            result.filename.reset(new std::string(RegisteredAssets::download(digits)));
        } else {
            boost::shared_ptr<std::string> bytes(new std::string());
            Http(id.toString()).get(*bytes);
            result.data = bytes;
        }
        boost::mutex::scoped_lock lock(contentCacheMutex);
        contentCache[id] = result;
	}
	catch (std::exception& e) {
        {
            boost::mutex::scoped_lock lock(requestSync);
            failedUrls.push_front(id.c_str());
        }
        StandardOut::singleton()->print(MESSAGE_ERROR, "Content failed for %s because %s", id.c_str(), e.what());
	}

	{
		boost::mutex::scoped_lock lock(requestSync);
		requestQueue.pop_front();
	}

	return worker_thread::more;
}

// Archived places use the same asset numbers with several historical URL spellings.
static std::string classicAssetNumber(const std::string& uri)
{
	const char* prefixes[]={"rbxassetid://","http://www.roblox.com/asset/?id=","https://www.roblox.com/asset/?id=",
		"http://www.roblox.com/asset?id=","https://www.roblox.com/asset?id="};
	for (size_t i=0;i<sizeof(prefixes)/sizeof(*prefixes);++i) {
		size_t n=strlen(prefixes[i]);
		if (uri.compare(0,n,prefixes[i])==0) {
			std::string id=uri.substr(n);
			if (!id.empty() && id.size()<=16 && id.find_first_not_of("0123456789")==std::string::npos) return id;
		}
	}
	return "";
}

bool ContentId::isRegisteredAsset() const
{
    static const std::string prefix("epikbloxassetid://");
    if (id.compare(0,prefix.size(),prefix) != 0) return false;
    std::string number = id.substr(prefix.size());
    return !number.empty() && number.size() <= 16 && number[0] != '0' &&
        number.find_first_not_of("0123456789") == std::string::npos &&
        (number.size() < 16 || number <= "9007199254740991");
}

static bool profileMedia(const std::string& path)
{
    const std::string prefix("epik-outfits/");
    size_t userEnd=path.find('/',prefix.size());
    if (userEnd==std::string::npos || userEnd<=prefix.size() || userEnd-prefix.size()>32) return false;
    std::string user=path.substr(prefix.size(),userEnd-prefix.size());
    if (user.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_-")!=std::string::npos) return false;
    size_t revEnd=path.find('/',userEnd+1);
    if (revEnd==std::string::npos || revEnd-userEnd!=25) return false;
    if (path.substr(userEnd+1,24).find_first_not_of("0123456789abcdef")!=std::string::npos) return false;
    std::string file=path.substr(revEnd+1);
    size_t ext=file.find('.');
    if (ext==std::string::npos || ext==0) return false;
    const std::string stem=file.substr(0,ext), suffix=file.substr(ext);
    if (stem.find("wear")!=0) {
        static const std::string body(" head torso leftarm rightarm leftleg rightleg ");
        return body.find(" "+stem+" ")!=std::string::npos && stem.find(' ')==std::string::npos &&
            (suffix==".png" || suffix==".png.gloss.png");
    }
    size_t split=stem.find('_',4);
    if (split==std::string::npos || split==4 || split+1>=stem.size()) return false;
    return stem.substr(4,split-4).find_first_not_of("0123456789")==std::string::npos &&
        stem.substr(split+1).find_first_not_of("0123456789")==std::string::npos && (suffix==".png" || suffix==".mesh");
}

bool ContentId::isPlaceAsset() const
{
    if (isNull() || isRegisteredAsset()) return true;
    if (isAsset()) {
        std::string name = id.substr(11);
        std::replace(name.begin(),name.end(),'\\','/');
        for (size_t pos; (pos=name.find("//"))!=std::string::npos;) name.erase(pos,1);
        for (size_t i=0;i<name.size();++i)
            if (name[i]>='A' && name[i]<='Z') name[i] = (char)(name[i]-'A'+'a');
        if (name.find("epik-outfits/")==0)
            return profileMedia(name);
        static const char* const bundledFiles[] = {
#include "ClassicBundledMedia.inc"
        };
        return std::binary_search(bundledFiles,bundledFiles+sizeof(bundledFiles)/sizeof(*bundledFiles),name);
    }
    std::string number = classicAssetNumber(id);
    static const std::string bundled(" 1014475 1014476 1014609 1014610 1014611 1014616 1014617 1014618 1014631 1014650 1014651 1014652 1014653 1014654 1014655 1030776 1030777 ");
    return !number.empty() && bundled.find(" "+number+" ") != std::string::npos;
}

// FUNCTION: WEBSERVICE 0x10053050
// FUNCTION: ROBLOX 0x00580b60
ContentProvider::CachedContent* ContentProvider::loadContent(ContentId id, HttpRequestType httpRequestType)
{
	if (id.isNull()) {
		return NULL;
	}

	{
		boost::mutex::scoped_lock lock(contentCacheMutex);
		ContentCache::iterator iter = contentCache.find(id);
		if (iter != contentCache.end()) {
			return &iter->second;
		}
	}

	std::string number=classicAssetNumber(id.toString());
	if (!number.empty()) {
		std::string file=findAsset(ContentId::fromAssets("legacy/"+number+".lua"));
		if (number=="1030777") file=findAsset(ContentId::fromAssets("fonts/rocketlauncher.mesh"));
		if (number=="1030776") file=findAsset(ContentId::fromAssets("textures/rocketlaunchertex.png"));
		if (!file.empty()) {
			boost::mutex::scoped_lock lock(contentCacheMutex);
			CachedContent& entry=contentCache[id];
			entry.filename.reset(new std::string(file));
			return &entry;
		}
	}
	if (id.isFile()) {
		boost::shared_ptr<const std::string> filename(new std::string(findFile(id)));
		if (filename->empty()) {
			return NULL;
		}

		boost::mutex::scoped_lock lock(contentCacheMutex);
		CachedContent& content = contentCache[id];
		content.filename = filename;
		return &content;
	}

	if (id.isAsset()) {
		boost::shared_ptr<const std::string> filename(new std::string(findAsset(id)));
		if (filename->empty()) {
			return NULL;
		}

		boost::mutex::scoped_lock lock(contentCacheMutex);
		CachedContent& content = contentCache[id];
		content.filename = filename;
		return &content;
	}

	{
		boost::shared_ptr<const std::string> filename(new std::string(findHashFile(id)));
		if (!filename->empty()) {
			boost::mutex::scoped_lock lock(contentCacheMutex);
			CachedContent& content = contentCache[id];
			content.filename = filename;
			return &content;
		}
	}

	if (id.isRegisteredAsset() || id.isHttp()) {
		switch (httpRequestType) {
		case AsyncHttpRequest: {
            if (isUrlBad(id.c_str())) return NULL;
            boost::mutex::scoped_lock lock(requestSync);
            if (std::find(requestQueue.begin(), requestQueue.end(), id) != requestQueue.end()) return NULL;
            if (requestQueue.size() >= 256) return NULL;
            requestQueue.push_back(id);
            requestProcessor->wake();
		} break;

		case SyncHttpRequest: {
            if (id.isRegisteredAsset()) return loadContent(id, AsyncHttpRequest);
			boost::shared_ptr<std::string> response(new std::string());
			try {
				Http(id.toString()).get(*response);
			}
			catch (...) {
				boost::mutex::scoped_lock lock(requestSync);
				failedUrls.push_front(id.c_str());
				throw;
			}

			boost::mutex::scoped_lock lock(contentCacheMutex);
			CachedContent& content = contentCache[id];
			content.data = response;
			return &content;
		}
		}
	}

	return NULL;
}

// FUNCTION: WEBSERVICE 0x10053500
// FUNCTION: ROBLOX 0x00581010
std::string ContentProvider::getFile(ContentId ticket)
{
	CachedContent* content = loadContent(ticket, SyncHttpRequest);
	if (!content || !registerFile(content)) {
		throw std::runtime_error(G3D::format("Unable to load %s", ticket.c_str()));
	}

	return *content->filename;
}

// FUNCTION: WEBSERVICE 0x100535f0
// FUNCTION: ROBLOX 0x00581100
std::auto_ptr<std::istream> ContentProvider::getContent(ContentId ticket)
{
	CachedContent* content = loadContent(ticket, SyncHttpRequest);
	if (!content) {
		throw std::runtime_error(G3D::format("Unable to load %s", ticket.c_str()));
	}

	if (content->data) {
		return std::auto_ptr<std::istream>(new std::istringstream(*content->data));
	}
	else {
		std::istream* stream = new std::ifstream(content->filename->c_str(), std::ios_base::in | std::ios_base::binary);
		return std::auto_ptr<std::istream>(stream);
	}
}

// FUNCTION: WEBSERVICE 0x10053800
// FUNCTION: ROBLOX 0x00581310
ContentProvider::~ContentProvider()
{
	requestProcessor->join();
}

// FUNCTION: WEBSERVICE 0x10053900
// FUNCTION: ROBLOX 0x00581410
std::string ContentProvider::getAssetFile(const std::string& filePath)
{
	return getFile(ContentId::fromAssets(filePath));
}

// FUNCTION: WEBSERVICE 0x10053940
// FUNCTION: ROBLOX 0x00581450
bool ContentProvider::hasContent(ContentId id)
{
	return loadContent(id, NoHttpRequest) != NULL;
}

// FUNCTION: WEBSERVICE 0x100539c0
// FUNCTION: ROBLOX 0x005814d0
bool ContentProvider::requestContentFile(ContentId id, std::string& filename)
{
    return requestContentFile(id,filename,".png");
}

void ContentProvider::mediaError(const std::string& key, const char* message)
{
    if (isUrlBad(key.c_str())) return;
    {
        boost::mutex::scoped_lock lock(requestSync);
        failedUrls.push_front(key.c_str());
    }
    StandardOut::singleton()->print(MESSAGE_ERROR, "%s", message);
}

bool ContentProvider::availableMedia(ContentId id, const char* ext, CachedContent* content)
{
    if (!content) return false;
    if (!ext || !id.isRegisteredAsset()) return true;
    const std::string& path = *content->filename;
    if (path.size() >= strlen(ext) && path.compare(path.size()-strlen(ext),strlen(ext),ext)==0) return true;
    std::string message = "Expected registered " + std::string(ext) + " media for " + id.toString();
    mediaError(message,message.c_str());
    return false;
}

bool ContentProvider::requestContentFile(ContentId id, std::string& filename, const char* mediaExtension)
{
    if (mediaExtension && !id.isPlaceAsset()) {
        mediaError("source:"+id.toString(),"Upload this media at /assets/upload and use its Epikblox asset ID.");
        return false;
    }
	CachedContent* content = loadContent(id, AsyncHttpRequest);
	if (!availableMedia(id,mediaExtension,content)) return false;

	if (!registerFile(content)) {
		return false;
	}

	filename = *content->filename;
	return true;
}

// FUNCTION: WEBSERVICE 0x10053a80
// FUNCTION: ROBLOX 0x00581590
boost::shared_ptr<const std::string> ContentProvider::requestContentString(ContentId id)
{
    return requestContentString(id,NULL);
}

boost::shared_ptr<const std::string> ContentProvider::requestContentString(ContentId id, const char* mediaExtension)
{
    if (mediaExtension && !id.isPlaceAsset()) {
        mediaError("source:"+id.toString(),"Upload this media at /assets/upload and use its Epikblox asset ID.");
        return boost::shared_ptr<const std::string>();
    }
	CachedContent* content = loadContent(id, AsyncHttpRequest);
	if (!availableMedia(id,mediaExtension,content)) {
		return boost::shared_ptr<const std::string>();
	}

	boost::mutex::scoped_lock lock(contentCacheMutex);
	if (!content->data) {
		std::ifstream stream(content->filename->c_str(), std::ios_base::in | std::ios_base::binary);

		std::ostringstream data;
		boost::iostreams::copy(stream, data);
		content->data.reset(new std::string(data.str()));
	}
	return content->data;
}

// FUNCTION: WEBSERVICE 0x10053ce0
// FUNCTION: ROBLOX 0x00581770
ContentId ContentProvider::readContent(const char* id, std::istream& stream, unsigned long dataLength)
{
	if (!id || strlen(id) != 32 || strspn(id, "0123456789abcdefABCDEF") != 32)
		throw std::runtime_error("Invalid embedded content identifier");
	ContentId result(id);
	bool cached = hasContent(result);
	CPath directory = getLocalCachePath(true);
	CPath destination(directory);
	destination.Append(id);
	char temp[MAX_PATH] = {0};
	std::ofstream output;
	if (!cached) {
		if (!GetTempFileName(directory, "epk", 0, temp)) throw std::runtime_error("Cannot create asset cache file");
		output.open(temp, std::ios::binary | std::ios::trunc);
	}
	try {
		char buffer[8192];
		while (dataLength) {
			unsigned long count = dataLength < sizeof(buffer) ? dataLength : sizeof(buffer);
			if (!stream.read(buffer, count)) throw std::runtime_error("Truncated embedded asset");
			if (!cached && !output.write(buffer, count)) throw std::runtime_error("Cannot write cached asset");
			dataLength -= count;
		}
		if (!cached) {
			output.close();
			if (!output) throw std::runtime_error("Cannot finish cached asset");
			if (!MoveFileEx(temp, destination, MOVEFILE_WRITE_THROUGH)) {
				if (GetLastError() != ERROR_ALREADY_EXISTS && GetLastError() != ERROR_FILE_EXISTS)
					throw std::runtime_error("Cannot publish cached asset");
				DeleteFile(temp);
			}
		}
	} catch (...) {
		if (output.is_open()) output.close();
		if (*temp) DeleteFile(temp);
		throw;
	}

	return result;
}

// FUNCTION: WEBSERVICE 0x10053f00
// FUNCTION: ROBLOX 0x00581910
void ContentProvider::load(ContentId id, std::vector<boost::shared_ptr<Instance> >& instances)
{
	boost::scoped_ptr<std::istream> stream(getContent(id));

	if (!stream.get() || !*stream) throw std::runtime_error("Cannot open " + id.toString());
	TextXmlParser machine(stream->rdbuf());
	boost::scoped_ptr<XmlElement> root(machine.parse());

	SerializerV2().loadInstances(root.get(), instances);
}

// FUNCTION: WEBSERVICE 0x10054040
// FUNCTION: ROBLOX 0x00581a50
ContentProvider::ContentProvider()
{
	char path[MAX_PATH];
	if (SHGetFolderPathAndSubDir(NULL, CSIDL_COMMON_APPDATA, NULL, 0, "Epikblox\\content\\", path) == S_OK) {
		if (CPath(path).IsDirectory()) setAssetFolder(path);
	}

	requestProcessor.reset(new worker_thread(boost::bind(&ContentProvider::processRequests, this), "rbx_content"));
}

} // namespace RBX
