#pragma once

#include <ReactCommon/JavaTurboModule.h>
#include <ReactCommon/TurboModule.h>

#include <memory>
#include <string>

namespace facebook::react {

// Serves the app's own specs and, on the full flavor, the online-only ones; it is
// REACT_NATIVE_APP_MODULE_PROVIDER there (CMakeLists.txt).
std::shared_ptr<TurboModule> keycardpal_online_ModuleProvider(
    const std::string& moduleName,
    const JavaTurboModule::InitParams& params);

} // namespace facebook::react
