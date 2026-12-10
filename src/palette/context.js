import { createContext, useContext } from "react";

export const PaletteContext = createContext(null);
export const usePalette = () => useContext(PaletteContext);
