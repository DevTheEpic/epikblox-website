#ifndef UTIL_CLASSIC_ASSET_DOWNLOAD_H
#define UTIL_CLASSIC_ASSET_DOWNLOAD_H

#include <windows.h>
#include <wininet.h>
#include <wincrypt.h>
#include <shlobj.h>
#include <fstream>
#include <cstring>
#include <stdexcept>
#include <string>

#pragma comment(lib, "wininet.lib")
#pragma comment(lib, "advapi32.lib")

namespace RBX { namespace RegisteredAssets {

class InternetHandle
{
public:
    HINTERNET value;
    explicit InternetHandle(HINTERNET handle) : value(handle) {
        if (!value) throw std::runtime_error("Cannot connect to the Epikblox asset registry");
    }
    ~InternetHandle() { InternetCloseHandle(value); }
private:
    InternetHandle(const InternetHandle&);
    InternetHandle& operator=(const InternetHandle&);
};

inline std::string responseHeader(HINTERNET request, DWORD kind, const char* custom = NULL)
{
    char result[256] = {0};
    if (custom) strcpy_s(result, sizeof(result), custom);
    DWORD size = sizeof(result);
    if (!HttpQueryInfoA(request, kind, result, &size, NULL))
        throw std::runtime_error("Missing or invalid asset response header");
    return std::string(result, size);
}

inline const char* extension(const std::string& type, DWORD& limit)
{
    if (type == "image/png") { limit = 512 * 1024; return ".png"; }
    if (type == "audio/wav") { limit = 5 * 1024 * 1024; return ".wav"; }
    if (type == "application/vnd.epikblox.mesh") { limit = 1024 * 1024; return ".mesh"; }
    throw std::runtime_error("Unsupported registered media type");
}

inline std::string sha256(const std::string& data)
{
    HCRYPTPROV provider = 0;
    HCRYPTHASH hash = 0;
    if (!CryptAcquireContextA(&provider, NULL, NULL, 24, CRYPT_VERIFYCONTEXT))
        throw std::runtime_error("Cannot verify the asset checksum");
    BYTE bytes[32];
    DWORD length = sizeof(bytes);
    bool ok = CryptCreateHash(provider, 0x800c, 0, 0, &hash) &&
        CryptHashData(hash, (const BYTE*)data.data(), (DWORD)data.size(), 0) &&
        CryptGetHashParam(hash, HP_HASHVAL, bytes, &length, 0) && length == sizeof(bytes);
    if (hash) CryptDestroyHash(hash);
    CryptReleaseContext(provider, 0);
    if (!ok) throw std::runtime_error("Cannot verify the asset checksum");
    const char* hex = "0123456789abcdef";
    std::string result;
    for (unsigned i = 0; i < sizeof(bytes); ++i) {
        result += hex[bytes[i] >> 4]; result += hex[bytes[i] & 15];
    }
    return result;
}

inline bool matchesCachedFile(const std::string& path, const std::string& digest, DWORD limit)
{
    std::ifstream file(path.c_str(),std::ios::binary | std::ios::ate);
    if (!file) return false;
    const std::streamoff size=file.tellg();
    if (size < 1 || size > (std::streamoff)limit) return false;
    file.seekg(0);
    std::string bytes((size_t)size,'\0');
    if (!file.read(&bytes[0],(std::streamsize)size)) return false;
    return sha256(bytes)==digest;
}

inline std::string receive(HINTERNET request, const std::string& directoryPath)
{
    if (responseHeader(request, HTTP_QUERY_STATUS_CODE) != "200")
        throw std::runtime_error("Asset is unavailable. Check the published Epikblox asset ID");
    DWORD limit = 0;
    const char* ext = extension(responseHeader(request, HTTP_QUERY_CONTENT_TYPE), limit);
    const std::string digest = responseHeader(request, HTTP_QUERY_CUSTOM, "X-Content-SHA256");
    if (digest.size() != 64 || digest.find_first_not_of("0123456789abcdef") != std::string::npos)
        throw std::runtime_error("Invalid registered asset checksum");
    const std::string destination = directoryPath + "\\" + digest + ext;
    DWORD length = 0, size = sizeof(length);
    bool hasLength = HttpQueryInfoA(request, HTTP_QUERY_CONTENT_LENGTH | HTTP_QUERY_FLAG_NUMBER, &length, &size, NULL) != FALSE;
    if (hasLength && (!length || length > limit)) throw std::runtime_error("Invalid registered asset size");
    if (matchesCachedFile(destination,digest,limit)) return destination;
    std::string data;
    if (hasLength) data.reserve(length);
    DWORD started = GetTickCount();
    for (;;) {
        char buffer[16384];
        DWORD received = 0;
        if (GetTickCount() - started > 30000 || !InternetReadFile(request, buffer, sizeof(buffer), &received))
            throw std::runtime_error("Registered asset download timed out");
        if (!received) break;
        if (data.size() + received > limit) throw std::runtime_error("Registered asset exceeds its size limit");
        data.append(buffer, received);
    }
    if (data.empty() || (hasLength && length != data.size()) || sha256(data) != digest)
        throw std::runtime_error("Incomplete or corrupt registered asset");
    char temporary[MAX_PATH] = {0};
    if (!GetTempFileNameA(directoryPath.c_str(), "epk", 0, temporary))
        throw std::runtime_error("Cannot create a registered asset cache entry");
    HANDLE file = CreateFileA(temporary, GENERIC_WRITE, 0, NULL, TRUNCATE_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    DWORD written = 0;
    bool ok = file != INVALID_HANDLE_VALUE && WriteFile(file, data.data(), (DWORD)data.size(), &written, NULL) &&
        written == data.size();
    if (file != INVALID_HANDLE_VALUE) ok = CloseHandle(file) && ok;
    if (!ok || !MoveFileExA(temporary, destination.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        DeleteFileA(temporary);
        if (ok && matchesCachedFile(destination,digest,limit)) return destination;
        throw std::runtime_error("Cannot store the verified Epikblox asset");
    }
    return destination;
}

inline std::string download(const std::string& id)
{
    InternetHandle internet(InternetOpenA("Epikblox Assets", INTERNET_OPEN_TYPE_PRECONFIG, NULL, NULL, 0));
    DWORD timeout = 8000;
    InternetSetOptionA(internet.value, INTERNET_OPTION_CONNECT_TIMEOUT, &timeout, sizeof(timeout));
    InternetSetOptionA(internet.value, INTERNET_OPTION_SEND_TIMEOUT, &timeout, sizeof(timeout));
    InternetSetOptionA(internet.value, INTERNET_OPTION_RECEIVE_TIMEOUT, &timeout, sizeof(timeout));
    InternetHandle site(InternetConnectA(internet.value, "epikblox-website.justusguy421.workers.dev",
        INTERNET_DEFAULT_HTTPS_PORT, NULL, NULL, INTERNET_SERVICE_HTTP, 0, 0));
    std::string path = "/api/assets/" + id + "/content";
    DWORD flags = INTERNET_FLAG_SECURE | INTERNET_FLAG_NO_AUTO_REDIRECT | INTERNET_FLAG_NO_COOKIES |
        INTERNET_FLAG_NO_AUTH | INTERNET_FLAG_NO_UI | INTERNET_FLAG_RELOAD | INTERNET_FLAG_NO_CACHE_WRITE;
    InternetHandle request(HttpOpenRequestA(site.value, "GET", path.c_str(), NULL, NULL, NULL, flags, 0));
    if (!HttpSendRequestA(request.value, NULL, 0, NULL, 0))
        throw std::runtime_error("The Epikblox asset registry is unavailable");
    char user[MAX_PATH];
    if (FAILED(SHGetFolderPathA(NULL, CSIDL_LOCAL_APPDATA, NULL, SHGFP_TYPE_CURRENT, user)))
        throw std::runtime_error("Cannot open the local Epikblox asset cache");
    std::string directory = std::string(user) + "\\Epikblox\\ClassicStudio\\Registered";
    int made = SHCreateDirectoryExA(NULL,directory.c_str(),NULL);
    if (made != ERROR_SUCCESS && made != ERROR_ALREADY_EXISTS && made != ERROR_FILE_EXISTS)
        throw std::runtime_error("Cannot create the local Epikblox asset cache");
    return receive(request.value,directory);
}

} }

#endif
