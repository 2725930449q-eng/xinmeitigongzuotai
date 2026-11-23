Option Explicit
' ??????????????????????
Dim sh, fso, root, nodePath, cmd
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = root

nodePath = "C:\Users\27259\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
If Not fso.FileExists(nodePath) Then
  nodePath = "node"
End If

cmd = """" & nodePath & """ """ & root & "\scripts\supervise-agent.js"""
sh.Run cmd, 0, False
