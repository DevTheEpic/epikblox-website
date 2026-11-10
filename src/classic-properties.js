const instance = {Name:'string',archivable:'bool'};
const playersProperties = {
  ...instance,
  "MaxPlayers": 'int'
};
const debrisProperties = {
  ...instance,
  "MaxItems": 'int'
};
const stringValueProperties = {
  ...instance,
  "Value": 'string'
};
const intValueProperties = {
  ...instance,
  "Value": 'int'
};
const numberValueProperties = {
  ...instance,
  "Value": 'double'
};
const boolValueProperties = {
  ...instance,
  "Value": 'bool'
};
const objectValueProperties = {
  ...instance,
  "Value": 'Ref'
};
const cFrameValueProperties = {
  ...instance,
  "Value": 'CoordinateFrame'
};
const vector3ValueProperties = {
  ...instance,
  "Value": 'Vector3'
};
const color3ValueProperties = {
  ...instance,
  "Value": 'Color3'
};
const bodyForceProperties = {
  ...instance,
  "force": 'Vector3'
};
const messageProperties = {
  ...instance,
  "Text": 'string'
};
const shirtGraphicProperties = {
  ...instance,
  "Graphic": 'Content'
};
const hopperBinProperties = {
  ...instance,
  "BinType": 'token',
  "TextureId": 'Content'
};
const hatProperties = {
  ...instance,
  "AttachmentPoint": 'CoordinateFrame',
  "BackendAccoutrementState": 'int'
};
const bodyThrustProperties = {
  ...bodyForceProperties,
  "location": 'Vector3'
};
const scriptProperties = {
  ...instance,
  "Disabled": 'bool',
  "LinkedSource": 'Content',
  "Source": 'string'
};
const bodyVelocityProperties = {
  ...instance,
  "P": 'float',
  "maxForce": 'Vector3',
  "velocity": 'Vector3'
};
const explosionProperties = {
  ...instance,
  "BlastPressure": 'float',
  "BlastRadius": 'float',
  "Position": 'Vector3'
};
const soundServiceProperties = {
  ...instance,
  "AmbientReverb": 'token',
  "DistanceFactor": 'float',
  "DopplerScale": 'float',
  "RolloffScale": 'float'
};
const teamProperties = {
  ...instance,
  "AutoAssignable": 'bool',
  "AutoColorCharacters": 'bool',
  "Score": 'int',
  "TeamColor": 'int'
};
const cameraProperties = {
  ...instance,
  "CameraSubject": 'Ref',
  "CameraType": 'token',
  "CoordinateFrame": 'CoordinateFrame',
  "Focus": 'CoordinateFrame'
};
const modelProperties = {
  ...instance,
  "Controller": 'token',
  "ControllerFlagShown": 'bool',
  "ModelInPrimary": 'CoordinateFrame',
  "PrimaryPart": 'Ref'
};
const decalProperties = {
  ...instance,
  "Face": 'token',
  "Shiny": 'float',
  "Specular": 'float',
  "Texture": 'Content'
};
const snapProperties = {
  ...instance,
  "C0": 'CoordinateFrame',
  "C1": 'CoordinateFrame',
  "Part0": 'Ref',
  "Part1": 'Ref'
};
const bodyPositionProperties = {
  ...instance,
  "D": 'float',
  "P": 'float',
  "maxForce": 'Vector3',
  "position": 'Vector3'
};
const bodyGyroProperties = {
  ...instance,
  "D": 'float',
  "P": 'float',
  "cframe": 'CoordinateFrame',
  "maxTorque": 'Vector3'
};
const motorFeatureProperties = {
  ...instance,
  "FaceId": 'token',
  "InOut": 'token',
  "LeftRight": 'token',
  "TopBottom": 'token'
};
const shirtProperties = {
  ...shirtGraphicProperties,
  "LeftSleeveColor": 'int',
  "RightSleeveColor": 'int',
  "TorsoColor": 'int'
};
const workspaceProperties = {
  ...modelProperties,
  "CurrentCamera": 'Ref'
};
const toolProperties = {
  ...instance,
  "ActivationState": 'int',
  "BackendToolState": 'int',
  "Enabled": 'bool',
  "Grip": 'CoordinateFrame',
  "TextureId": 'Content'
};
const specialMeshProperties = {
  ...instance,
  "MeshId": 'Content',
  "MeshType": 'token',
  "Scale": 'Vector3',
  "TextureId": 'Content',
  "VertexColor": 'Vector3'
};
const soundProperties = {
  ...instance,
  "Looped": 'bool',
  "PlayCount": 'int',
  "PlayOnRemove": 'bool',
  "SoundId": 'Content',
  "Volume": 'float'
};
const lightingProperties = {
  ...instance,
  "BottomAmbientV9": 'Color3',
  "ClearColor": 'Color3',
  "GeographicLatitude": 'float',
  "SpotLightV9": 'Color3',
  "TimeOfDay": 'string',
  "TopAmbientV9": 'Color3'
};
const textureProperties = {
  ...decalProperties,
  "StudsPerTileU": 'float',
  "StudsPerTileV": 'float'
};
const bodyColorsProperties = {
  ...instance,
  "HeadColor": 'int',
  "LeftArmColor": 'int',
  "LeftLegColor": 'int',
  "RightArmColor": 'int',
  "RightLegColor": 'int',
  "TorsoColor": 'int'
};
const flagProperties = {
  ...toolProperties,
  "TeamColor": 'int'
};
const motorProperties = {
  ...snapProperties,
  "CurrentAngle": 'float',
  "DesiredAngle": 'float',
  "MaxVelocity": 'float'
};
const skyProperties = {
  ...instance,
  "CelestialBodiesShown": 'bool',
  "SkyboxBk": 'Content',
  "SkyboxDn": 'Content',
  "SkyboxFt": 'Content',
  "SkyboxLf": 'Content',
  "SkyboxRt": 'Content',
  "SkyboxUp": 'Content',
  "StarCount": 'int'
};
const humanoidProperties = {
  ...instance,
  "Health": 'float',
  "Jump": 'bool',
  "MaxHealth": 'float',
  "Sit": 'bool',
  "TargetPoint": 'Vector3',
  "WalkDirection": 'Vector3',
  "WalkRotationalVelocity": 'float',
  "WalkToPart": 'Ref',
  "WalkToPoint": 'Vector3'
};
const rocketPropulsionProperties = {
  ...instance,
  "CartoonFactor": 'float',
  "MaxSpeed": 'float',
  "MaxThrust": 'float',
  "MaxTorque": 'Vector3',
  "Target": 'Ref',
  "TargetOffset": 'Vector3',
  "TargetRadius": 'float',
  "ThrustD": 'float',
  "ThrustP": 'float',
  "TurnD": 'float',
  "TurnP": 'float'
};
const partProperties = {
  ...instance,
  "Anchored": 'bool',
  "BackParamA": 'float',
  "BackParamB": 'float',
  "BackSurface": 'token',
  "BackSurfaceInput": 'token',
  "BottomParamA": 'float',
  "BottomParamB": 'float',
  "BottomSurface": 'token',
  "BottomSurfaceInput": 'token',
  "BrickColor": 'int',
  "CFrame": 'CoordinateFrame',
  "CanCollide": 'bool',
  "Controller": 'token',
  "ControllerFlagShown": 'bool',
  "DraggingV1": 'bool',
  "Elasticity": 'float',
  "FormFactor": 'token',
  "Friction": 'float',
  "FrontParamA": 'float',
  "FrontParamB": 'float',
  "FrontSurface": 'token',
  "FrontSurfaceInput": 'token',
  "LeftParamA": 'float',
  "LeftParamB": 'float',
  "LeftSurface": 'token',
  "LeftSurfaceInput": 'token',
  "Locked": 'bool',
  "Reflectance": 'float',
  "RightParamA": 'float',
  "RightParamB": 'float',
  "RightSurface": 'token',
  "RightSurfaceInput": 'token',
  "RotVelocity": 'Vector3',
  "TopParamA": 'float',
  "TopParamB": 'float',
  "TopSurface": 'token',
  "TopSurfaceInput": 'token',
  "Transparency": 'float',
  "Velocity": 'Vector3',
  "shape": 'token',
  "size": 'Vector3'
};
const flagStandProperties = {
  ...partProperties,
  "TeamColor": 'int'
};
const spawnLocationProperties = {
  ...flagStandProperties,
  "AllowTeamChangeOnTouch": 'bool',
  "Duration": 'int',
  "Neutral": 'bool'
};

export const classicProperties = {
  Accoutrement: hatProperties,
  Backpack: instance,
  BodyColors: bodyColorsProperties,
  BodyForce: bodyForceProperties,
  BodyGyro: bodyGyroProperties,
  BodyPosition: bodyPositionProperties,
  BodyThrust: bodyThrustProperties,
  BodyVelocity: bodyVelocityProperties,
  BoolValue: boolValueProperties,
  BrickColorValue: intValueProperties,
  CFrameValue: cFrameValueProperties,
  Camera: cameraProperties,
  Color3Value: color3ValueProperties,
  ControllerService: instance,
  Debris: debrisProperties,
  Decal: decalProperties,
  Explosion: explosionProperties,
  Flag: flagProperties,
  FlagStand: flagStandProperties,
  Folder: instance,
  ForceField: instance,
  Geometry: instance,
  Glue: snapProperties,
  Hat: hatProperties,
  Hint: messageProperties,
  Hole: motorFeatureProperties,
  HopperBin: hopperBinProperties,
  Humanoid: humanoidProperties,
  IntValue: intValueProperties,
  JointsService: instance,
  Lighting: lightingProperties,
  LocalScript: scriptProperties,
  Message: messageProperties,
  Model: modelProperties,
  Motor: motorProperties,
  MotorFeature: motorFeatureProperties,
  NumberValue: numberValueProperties,
  ObjectValue: objectValueProperties,
  Part: partProperties,
  Players: playersProperties,
  ReplicatedStorage: instance,
  RocketPropulsion: rocketPropulsionProperties,
  Rotate: snapProperties,
  RotateP: snapProperties,
  RotateV: snapProperties,
  RunService: instance,
  Script: scriptProperties,
  Seat: partProperties,
  Selection: instance,
  ServerScriptService: instance,
  ServerStorage: instance,
  Shirt: shirtProperties,
  ShirtGraphic: shirtGraphicProperties,
  Sky: skyProperties,
  Snap: snapProperties,
  Sound: soundProperties,
  SoundService: soundServiceProperties,
  SpawnLocation: spawnLocationProperties,
  SpecialMesh: specialMeshProperties,
  StarterPack: instance,
  StringValue: stringValueProperties,
  Team: teamProperties,
  Teams: instance,
  Texture: textureProperties,
  Tool: toolProperties,
  Vector3Value: vector3ValueProperties,
  Weld: snapProperties,
  Workspace: workspaceProperties
};
