#include "v8xml/XmlSerializer.h"

#include "reflection/type.h"
#include "util/ContentProvider.h"
#include "util/Name.h"
#include "util/base64.hpp"
#include "v8xml/XmlElement.h"

#include <G3D/format.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <istream>
#include <iterator>
#include <memory>
#include <ostream>
#include <sstream>
#include <stdexcept>
#include <string>

// GLOBAL: WEBSERVICE 0x102d21b0
// GLOBAL: ROBLOX 0x00933258
// clang-format off
static bool whitespaces[256] = {
	0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0,
	0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
	1
};
// clang-format on

// FUNCTION: WEBSERVICE 0x10084b30
// FUNCTION: ROBLOX 0x0059d1e0
bool isCloseTag(const std::string& test)
{
	if (test.length() >= 2) {
		return test.substr(0, 2) == "</";
	}

	return false;
}

// FUNCTION: WEBSERVICE 0x10084bc0
// FUNCTION: ROBLOX 0x0059d270
bool endsWithClose(const std::string& test)
{
	size_t length = test.length();
	if (length >= 2) {
		return test.substr(length - 2, 2) == "/>";
	}

	return false;
}

// FUNCTION: WEBSERVICE 0x10084c50
// FUNCTION: ROBLOX 0x0059d300
void TextXmlParser::skipWhitespace()
{
	while (buffer->sgetc() != EOF && whitespaces[static_cast<unsigned char>(buffer->sgetc())]) {
		buffer->sbumpc();
	}
}

// FUNCTION: WEBSERVICE 0x10084c90
// FUNCTION: ROBLOX 0x0059d340
std::string TextXmlParser::readFirstTag()
{
	skipWhitespace();
	if (buffer->sgetc() == 0xef) {
		if (buffer->sbumpc() != 0xef || buffer->sbumpc() != 0xbb || buffer->sbumpc() != 0xbf)
			throw std::runtime_error("Invalid UTF-8 byte-order mark");
	}
	return readTag();
}

// FUNCTION: WEBSERVICE 0x10084e20
// FUNCTION: ROBLOX 0x0059d4d0
std::string TextXmlParser::readTag()
{
	skipWhitespace();

	if (buffer->sbumpc() != '<')
		throw std::runtime_error("Expected an XML tag");

	std::string result("<");
	int quote = 0;
	for (;;) {
		int c = buffer->sbumpc();
		if (c == EOF)
			throw std::runtime_error("Unexpected end of file in an XML tag");
		result += static_cast<char>(c);
		if (quote) {
			if (c == quote) quote = 0;
		} else if (c == '"' || c == 39) {
			quote = c;
		} else if (c == '>') {
			break;
		}
	}
	return result;
}

// FUNCTION: WEBSERVICE 0x10084ef0
// FUNCTION: ROBLOX 0x0059d5a0
std::string decodeString(std::string source)
{
	std::string result;
	unsigned int i = 0;
	while (i < source.size()) {
		char c = source[i++];
		if (c == '&') {
			std::string entity;
			while (i < source.size()) {
				c = source[i++];
				if (c == ';') {
					break;
				}
				entity += c;
			}

			if (entity == "lt") {
				result += '<';
			}
			else if (entity == "gt") {
				result += '>';
			}
			else if (entity == "amp") {
				result += '&';
			}
			else if (entity == "quot") {
				result += '"';
			}
			else if (entity == "apos") {
				result += '\'';
			}
			else if (!entity.empty() && entity[0] == '#') {
				result += (char) atoi(entity.substr(1).c_str());
			}
		}
		else {
			result += c;
		}
	}
	return result;
}

// FUNCTION: WEBSERVICE 0x10085160
// FUNCTION: ROBLOX 0x0059d810
std::string TextXmlParser::readText(bool decode)
{

	std::string result;
	while (buffer->sgetc() != '<') {
		if (buffer->sgetc() == EOF) throw std::runtime_error("Unexpected end of XML text");
		result += (char) buffer->sbumpc();
	}

	if (result.find_first_not_of(" \t\r\n") == std::string::npos) return "";
	if (decode) {
		result = decodeString(result);
	}

	return result;
}

// FUNCTION: WEBSERVICE 0x10085230
// FUNCTION: ROBLOX 0x0059d8e0
std::string TextXmlParser::removeTag(const std::string& contents, int& index)
{
	unsigned int start = 0;
	while (start < contents.size() && whitespaces[static_cast<unsigned char>(contents[start])]) {
		start++;
	}

	unsigned int end = start;
	while (end < contents.size() && !whitespaces[static_cast<unsigned char>(contents[end])]) {
		end++;
	}

	std::string result = contents.substr(start, end - start);
	index = end + 1;
	return result;
}

// FUNCTION: WEBSERVICE 0x100852d0
// FUNCTION: ROBLOX 0x0059d980
std::string TextXmlParser::findNextToken(const std::string& contents, int& index)
{
	unsigned int start = index;
	while (start < contents.size() && whitespaces[static_cast<unsigned char>(contents[start])]) {
		start++;
	}

	bool inQuotes = false;
	unsigned int end;
	for (end = start; end < contents.size(); end++) {
		if (contents[end] == '"') {
			inQuotes = !inQuotes;
		}
		else if (!inQuotes && whitespaces[static_cast<unsigned char>(contents[end])]) {
			break;
		}
	}

	if (end != start) {
		std::string answer = contents.substr(start, end - start);
		index = end + 1;
		return answer;
	}

	index = contents.size();
	return "";
}

// FUNCTION: WEBSERVICE 0x10085810
// FUNCTION: ROBLOX 0x0059df50
void TextXmlWriter::writeCloseTag(const XmlElement* element, int depth)
{
	for (int i = 0; i < depth; ++i) {
		stream << '\t';
	}

	stream << "</" << element->getTag().name << '>';
}

// FUNCTION: WEBSERVICE 0x10085870
// FUNCTION: ROBLOX 0x0059dfb0
void TextXmlWriter::serialize(const XmlElement* xmlNode, int depth)
{
	if (xmlNode != NULL) {
		serializeNode(xmlNode, depth);

		const XmlElement* child = xmlNode->firstChild();

		if (child != NULL) {
			while (child != NULL) {
				stream << '\n';
				serialize(child, depth + 1);
				child = child->nextSibling();
			}

			stream << '\n';

			writeCloseTag(xmlNode, depth);
		}
		else {
			writeCloseTag(xmlNode, 0);
		}
	}
}

// FUNCTION: WEBSERVICE 0x10086220
// FUNCTION: ROBLOX 0x0059e960
void TextXmlWriter::encodedWrite(std::ostream& stream, const char* text)
{
	size_t num = strlen(text);

	for (size_t i = 0; i < num; ++i) {
		char c = *text++;

		if (c == '<') {
			stream << "&lt;";
		}
		else if (c == '>') {
			stream << "&gt;";
		}
		else if (c == '&') {
			stream << "&amp;";
		}
		else if (c == '"') {
			stream << "&quot;";
		}
		else if (c == '\'') {
			stream << "&apos;";
		}
		else if (c < ' ' || c > '~') {
			char buffer[8];

			sprintf(buffer, "&#%d;", (unsigned char) c);

			stream << buffer;
		}
		else {
			stream << c;
		}
	}
}

// FUNCTION: WEBSERVICE 0x10086310
// FUNCTION: ROBLOX 0x0059ea50
XmlElement* TextXmlParser::parseAttributes(const std::string& currentTag)
{
	const std::string guts = currentTag.substr(1, currentTag.size() - (endsWithClose(currentTag) ? 3 : 2));
	const char* space = " \t\r\n";
	size_t cursor = guts.find_first_of(space);
	if (guts.empty() || cursor == 0) throw std::runtime_error("Empty XML tag name");
	std::auto_ptr<XmlElement> element(new XmlElement(RBX::Name::lookup(guts.substr(0, cursor))));
	while (cursor < guts.size()) {
		size_t start = guts.find_first_not_of(space, cursor);
		if (start == std::string::npos) break;
		size_t end = guts.find_first_of("= \t\r\n", start);
		if (end == start || end == std::string::npos) throw std::runtime_error("Invalid XML attribute");
		size_t equals = guts.find_first_not_of(space, end);
		if (equals == std::string::npos || guts[equals] != '=') throw std::runtime_error("Missing attribute value");
		size_t quote = guts.find_first_not_of(space, equals + 1);
		if (quote == std::string::npos || (guts[quote] != '"' && guts[quote] != 39))
			throw std::runtime_error("Missing XML attribute quote");
		cursor = guts.find(guts[quote], quote + 1);
		if (cursor == std::string::npos) throw std::runtime_error("Unterminated XML attribute");
		element->addAttribute(RBX::Name::lookup(guts.substr(start, end - start)), decodeString(guts.substr(quote + 1, cursor - quote - 1)));
		++cursor;
	}
	return element.release();
}

// FUNCTION: WEBSERVICE 0x10086590
// FUNCTION: ROBLOX 0x0059ecd0
void TextXmlWriter::serialize(const XmlElement* xmlNode)
{
	serialize(xmlNode, 0);
}

// FUNCTION: WEBSERVICE 0x10086af0
// FUNCTION: ROBLOX 0x0059f230
void TextXmlWriter::writeOpenTag(const XmlElement* element, int depth, const XmlAttribute* extraAttribute)
{
	for (int i = 0; i < depth; ++i) {
		stream << '\t';
	}

	stream << '<' << element->getTag().name;

	for (const XmlAttribute* attribute = element->getFirstAttribute(); attribute != NULL;
		 attribute = element->getNextAttribute(attribute)) {
		stream << ' ' << attribute->getTag().name << "=\"";

		encodedWrite(stream, attribute->toString(this));

		stream << '"';
	}

	if (extraAttribute != NULL) {
		stream << ' ' << extraAttribute->getTag().name << "=\"";

		encodedWrite(stream, extraAttribute->toString(this));

		stream << '"';
	}

	stream << '>';
}

// FUNCTION: WEBSERVICE 0x10086c90
// FUNCTION: ROBLOX 0x0059f3d0
XmlParser::XmlParser(std::streambuf* buffer) : buffer(buffer)
{
}

// FUNCTION: WEBSERVICE 0x10086cb0
// FUNCTION: ROBLOX 0x0059f3f0
void TextXmlWriter::serializeNode(const XmlElement* xmlNode, int depth)
{
	if (xmlNode->isValueType<RBX::ContentId>()) {
		writeOpenTag(xmlNode, depth, NULL);

		RBX::ContentId contentId;

		xmlNode->getValue(contentId);

		if (contentId.isNull()) {
			stream << "<null></null>";
		}
        else if (contentId.isPlaceAsset()) {
            stream << "<url>";
            encodedWrite(stream,contentId.c_str());
            stream << "</url>";
        }
		else {
			stream << "<hash>";
			stream << xmlNode->toString(this);
			stream << "</hash>";
		}
	}
	else {
		writeOpenTag(xmlNode, depth, NULL);

		encodedWrite(stream, xmlNode->toString(this));
	}
}

// STUB: WEBSERVICE 0x10086e00
// STUB: ROBLOX 0x0059f540
void TextXmlWriterWithEmbeddedContent::serializeNode(const XmlElement* xmlNode, int depth)
{
	if (xmlNode->isValueType<RBX::ContentId>()) {
		RBX::ContentId contentId;

		xmlNode->getValue(contentId);

		if (&contentId.mimeType() == &RBX::Name::getNullName()) {
			writeOpenTag(xmlNode, depth, NULL);
		}
		else {
			XmlAttribute mimeType(tag_mimeType, contentId.mimeType().name.c_str());

			writeOpenTag(xmlNode, depth, &mimeType);
		}

		if (xmlNode->findAttribute(name_xsinil) == NULL) {
			if (contentId.isNull()) {
				stream << "<null></null>";
			}
			else if (contentId.isAsset() || contentId.isHttp() || contentId.isRegisteredAsset()) {
				stream << "<url>";
				TextXmlWriter::encodedWrite(stream, contentId.c_str());
				stream << "</url>";
			}
			else if (contentId.toString().size()!=32 || contentId.toString().find_first_not_of("0123456789abcdefABCDEF")!=std::string::npos) {
                throw std::runtime_error("Upload this media at /assets/upload and use its Epikblox asset ID.");
            }
            else if (embeddedContent.find(contentId) == embeddedContent.end()) {
				embeddedContent.insert(contentId);

				std::auto_ptr<std::istream> contentStream;

				try {
					contentStream = RBX::ContentProvider::singleton().getContent(contentId);
				}
				catch (std::exception&) {
					goto hash;
				}

				if (&contentId.mimeType() == &RBX::Name::getNullName()) {
					stream << "<binary>";
				}
				else {
					stream << "<binary xmime:contentType=\"" << contentId.mimeType().name.c_str() << "\">";
				}

				if (!contentStream.get() || !*contentStream) throw std::runtime_error("Cannot read embedded content");
				std::istreambuf_iterator<char> _From(contentStream->rdbuf());
				std::ostreambuf_iterator<char> _Out(stream.rdbuf());
				std::istreambuf_iterator<char> _To;
				int _State;
				base64<char> encoder;
				encoder.put(_From, _To, _Out, _State, base64<char>::crlf());

				stream << "</binary>";
			}
			else {
			hash:
				embeddedContent.insert(contentId);

				stream << "<hash>";
				stream << xmlNode->toString(this);
				stream << "</hash>";
			}
		}
	}
	else {
		TextXmlWriter::serializeNode(xmlNode, depth);
	}
}

// FUNCTION: WEBSERVICE 0x10087650
// FUNCTION: ROBLOX 0x0059fbb0
std::auto_ptr<XmlElement> TextXmlParser::parse()
{
	if (buffer->sgetc() == EOF) {
		throw std::runtime_error("TextXmlParser::parse empty file");
	}

	std::auto_ptr<XmlElement> root;
	std::stack<std::string> openTags;
	bool firstTimeThrough = true;
	while (true) {
		std::string currentTag;

		if (firstTimeThrough) {
			firstTimeThrough = false;
			currentTag = readFirstTag();
			if (currentTag.substr(0, 2) == "<?") {
				continue;
			}
		}
		else {
			currentTag = readTag();
		}

		XmlElement* currentElement = elements.empty() ? NULL : elements.top();

		if (isCloseTag(currentTag)) {
			if (currentElement == NULL) {
				throw std::runtime_error(
					G3D::format("TextXmlParser::parse - Got close tag %s without open tag.", currentTag.c_str())
				);
			}

			std::string closingName = currentTag.substr(2, currentTag.find_first_of(" \t\r\n>", 2) - 2);
			if (openTags.top() != closingName) throw std::runtime_error("Mismatched XML closing tag");
			openTags.pop();
			elements.pop();

			if (elements.empty()) {
				return root;
			}
		}
		else {
			XmlElement* newElement = parseAttributes(currentTag);
			if (currentElement)
				currentElement->addChild(newElement);
			else
				root.reset(newElement);
			if (endsWithClose(currentTag)) {
				if (newElement->getTag() == RBX::Reflection::Type::singleton<RBX::ContentId>().tag)
					newElement->setValue(RBX::ContentId());
				if (!currentElement) return root;
				continue;
			}
			openTags.push(currentTag.substr(1, currentTag.find_first_of(" \t\r\n/>", 1) - 1));
			elements.push(newElement);

			if (newElement->getTag() == RBX::Reflection::Type::singleton<RBX::ContentId>().tag) {
				bool nil;
				XmlAttribute* xsinil = newElement->findAttribute(name_xsinil);
				if (xsinil != NULL && xsinil->getValue(nil) && nil) {
				}
				else if (readText(false) != "") {
				}
				else {
					const RBX::Name* mimeType;
					XmlAttribute* mimeTypeAttribute = newElement->findAttribute(tag_mimeType);
					if (mimeTypeAttribute != NULL) {
						mimeTypeAttribute->getValue(mimeType);
					}
					else {
						mimeType = &RBX::Name::getNullName();
					}

					std::string contentChild = readTag();
					std::string tagName = contentChild.substr(1, contentChild.find_first_of(" \t\r\n/>", 1) - 1);
					bool emptyChild = endsWithClose(contentChild);
					if (emptyChild && tagName != "null") throw std::runtime_error("Invalid empty content element");

					if (tagName.substr(0, 6) == "binary") {
						std::stringbuf encoded(readText(false), std::ios_base::in);
						std::istreambuf_iterator<char> _From(&encoded);
						std::istreambuf_iterator<char> _To;
						std::stringstream decoded;
						std::ostreambuf_iterator<char> _Out(decoded.rdbuf());
						base64<char> encoder;
						int _State = 0;
						encoder.get(_From, _To, _Out, _State);

						decoded.flush();
						RBX::ContentId contentId =
							RBX::ContentProvider::singleton().registerContent(decoded, *mimeType);

						std::string hash = RBX::MD5Hasher::convertToLegacyHash(contentId.toString());
						legacyHashes[hash] = contentId.toString();

						newElement->setValue(contentId);
					}
					else if (tag_hash == tagName) {
						std::string hash = readText(false);
						if (legacyHashes.find(hash) != legacyHashes.end()) {
							hash = legacyHashes[hash];
						}
						if (hash.size()!=32 || hash.find_first_not_of("0123456789abcdefABCDEF")!=std::string::npos)
                            throw std::runtime_error("Invalid embedded content hash");
                        newElement->setValue(RBX::ContentId(hash.c_str(), *mimeType));
					}
					else if (tagName.substr(0, 3) == "url") {
						RBX::ContentId uri(readText(true),*mimeType);
                        if (!uri.isPlaceAsset()) throw std::runtime_error("Upload the media at /assets/upload and use its Epikblox asset ID.");
                        newElement->setValue(uri);
					}
					else if (tag_null == tagName) {
						newElement->setValue(RBX::ContentId());
					}
					else {
						throw std::runtime_error(
							G3D::format("TextXmlParser::parse - Unknown tag '%s'.", tagName.substr(0, 32).c_str())
						);
					}

					std::string closingTag = emptyChild ? "</null>" : readTag();
					if (closingTag != "</" + tagName + ">") {
						throw std::runtime_error(
							G3D::format(
								"TextXmlParser::parse - '%s' should be a closing tag", closingTag.substr(0, 32).c_str()
							)
						);
					}
				}
			}
			else {
				newElement->setValue(readText(true));
			}

		}
	}
}

// FUNCTION: WEBSERVICE 0x10087f40
// FUNCTION: ROBLOX 0x005a04a0
XmlWriter::XmlWriter(std::ostream& stream) : stream(stream)
{
}
