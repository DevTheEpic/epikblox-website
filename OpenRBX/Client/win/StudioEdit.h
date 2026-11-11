#pragma once
#include "v8datamodel/DataModel.h"
namespace StudioEdit {
    void place(RBX::DataModel* model,RBX::Instance* object);
    void importLDraw(RBX::DataModel* model,const char* path);
    void insertPart(RBX::DataModel* model,RBX::Instance* parent);
    void insertNpc(RBX::DataModel* model,RBX::Instance* parent);
    void insert(RBX::DataModel* model,RBX::Instance* parent,const boost::shared_ptr<RBX::Instance>& object);
    bool canMoveSelection(RBX::DataModel* model,RBX::Instance* parent);
    void moveSelection(RBX::DataModel* model,RBX::Instance* parent);
}
