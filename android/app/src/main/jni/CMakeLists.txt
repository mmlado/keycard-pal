# React Native's default app setup. The full flavor also links the codegen'd specs
# of the online-only modules, which autolinking skips; Gradle passes their directories
# in KEYCARDPAL_ONLINE_CODEGEN_DIRS and nothing on offline.
#
# online/OnlineModuleProvider.cpp stays in a subdirectory: a .cpp next to this file
# replaces React Native's OnLoad.cpp.
cmake_minimum_required(VERSION 3.13)
project(appmodules)

include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)

if(KEYCARDPAL_ONLINE_CODEGEN_DIRS)
  # React Native defines the provider for the app's own specs; ours replaces it and calls it.
  get_target_property(app_options ${CMAKE_PROJECT_NAME} COMPILE_OPTIONS)
  if(app_options)
    list(FILTER app_options EXCLUDE REGEX "^-DREACT_NATIVE_APP_(CODEGEN_HEADER|MODULE_PROVIDER)=")
    set_target_properties(${CMAKE_PROJECT_NAME} PROPERTIES COMPILE_OPTIONS "${app_options}")
  endif()

  string(REPLACE "|" ";" online_codegen_dirs "${KEYCARDPAL_ONLINE_CODEGEN_DIRS}")
  set(online_codegen_index 0)
  foreach(codegen_dir ${online_codegen_dirs})
    add_subdirectory("${codegen_dir}" "online_codegen_${online_codegen_index}")
    math(EXPR online_codegen_index "${online_codegen_index} + 1")
    # Mirrors what ReactNative-application.cmake does for AUTOLINKED_LIBRARIES.
    get_property(codegen_targets DIRECTORY "${codegen_dir}" PROPERTY BUILDSYSTEM_TARGETS)
    target_link_libraries(${CMAKE_PROJECT_NAME} ${codegen_targets})
    foreach(codegen_target ${codegen_targets})
      target_link_libraries(${codegen_target} common_flags)
    endforeach()
  endforeach()

  target_sources(${CMAKE_PROJECT_NAME} PRIVATE online/OnlineModuleProvider.cpp)
  target_compile_definitions(${CMAKE_PROJECT_NAME}
    PRIVATE
    REACT_NATIVE_APP_CODEGEN_HEADER="online/OnlineModuleProvider.h"
    REACT_NATIVE_APP_MODULE_PROVIDER=keycardpal_online_ModuleProvider
  )
endif()
