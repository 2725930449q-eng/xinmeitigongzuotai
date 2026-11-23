' 以隐藏窗口方式启动工作台常驻守护，供 Windows 计划任务调用。
Dim fso, here, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
cmd = "cmd /c """ & here & "\run-supervised.cmd"""
CreateObject("WScript.Shell").Run cmd, 0, False
