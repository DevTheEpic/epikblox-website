#pragma once
#include "v8tree/Instance.h"
#include "v8xml/NetworkPlace.h"
#include <iosfwd>
#include <map>
#include <set>
#include <string>
#include <vector>

namespace ClassicStorage {
struct Change { std::string id,parent,type,xml; };
class Index {
protected:
    typedef boost::shared_ptr<RBX::Instance> Object;
    typedef std::map<std::string,Object> Objects;
    RBX::DataModel* model;
    Object root;
    RBX::PlaceReferents ids;
    std::map<RBX::Instance*,std::string> keys;
    Objects members;
    Index(RBX::DataModel* dm,const RBX::PlaceReferents& authored);
    bool isShared(const RBX::Instance* object) const;
    Object resolve(const std::string& id) const;
    std::string existingKey(RBX::Instance* object) const;
};
class Writer : public Index, public RBX::Listener<RBX::Instance,RBX::DescendentAdded>,
    public RBX::Listener<RBX::Instance,RBX::DescendentRemoving>, public RBX::Listener<RBX::Instance,RBX::PropertyChanged> {
    unsigned sequence;
    bool initial;
    std::set<std::string> dirty;
    std::string watch(RBX::Instance* object);
    void mark(RBX::Instance* object);
    virtual void onEvent(const RBX::Instance*,RBX::DescendentAdded);
    virtual void onEvent(const RBX::Instance*,RBX::DescendentRemoving);
    virtual void onEvent(const RBX::Instance*,RBX::PropertyChanged);
    std::string properties(RBX::Instance* object);
public:
    Writer(RBX::DataModel* dm,const RBX::PlaceReferents& authored);
    ~Writer();
    void flush(std::ostream& out);
};
class Reader : public Index {
    std::vector<Change> pending;
    size_t pendingBytes;
public:
    Reader(RBX::DataModel* dm,const RBX::PlaceReferents& authored):Index(dm,authored),pendingBytes(0){}
    void add(std::istringstream& input);
    void commit();
};
}
