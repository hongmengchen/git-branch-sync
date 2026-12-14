!define MUI_PAGE_CUSTOMFUNCTION_SHOW branchSyncInstallShow

!macro customHeader
  Function branchSyncInstallShow
    ${if} ${isUpdated}
      !insertmacro MUI_HEADER_TEXT "正在更新 ${PRODUCT_NAME}" "安装完成后，应用将自动启动。"
      SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:正在更新 ${PRODUCT_NAME} ${VERSION}"
    ${else}
      !insertmacro MUI_HEADER_TEXT "正在安装 ${PRODUCT_NAME}" "请稍候，安装完成后应用将自动启动。"
      SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:正在安装 ${PRODUCT_NAME} ${VERSION}"
    ${endIf}
  FunctionEnd
!macroend
