#pragma once
#include <boost/weak_ptr.hpp>
#include <iosfwd>
#include <map>
#include <string>
namespace RBX {
class DataModel;
class Instance;
typedef std::map<std::string,boost::weak_ptr<Instance> > PlaceReferents;
void readNetworkPlace(std::istream& stream,DataModel* model,PlaceReferents& ids);
}
