// Workspace context: the signed-in user, settings, model catalog, and unread counts.
import { createContext, useContext } from "react";

export const WorkspaceContext = createContext(null);
export const useWorkspace = () => useContext(WorkspaceContext);
