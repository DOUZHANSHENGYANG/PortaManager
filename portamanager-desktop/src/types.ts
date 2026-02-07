export enum ViewMode {
    Grid = 'grid',
    List = 'list'
}

export enum FileType {
    Folder = 'folder',
    Text = 'text',
    Image = 'image',
    Archive = 'archive',
    Pdf = 'pdf'
}

export interface FileItem {
    id: string;
    name: string;
    type: FileType;
    size?: string;
    dateModified: string;
    itemCount?: number;
}

export interface AppItem {
    id: string;
    name: string;
    version: string;
    category: string;
    status: 'Ready' | 'Update Available' | 'Updating';
    progress?: number;
    iconColor: string;
    icon: string;
    // New config fields
    execPath?: string;
    launchArgs?: string;
    description?: string;
}

export interface ShelfItem {
    id: string;
    type: 'note' | 'image' | 'file';
    content: string; // Text content or URL/Path
    title: string;
    timestamp: number;
    rotation: number;
    color: string;
}

export enum NavPage {
    FileExplorer = 'explorer',
    AppManager = 'apps',
    CreamyShelf = 'shelf',
    Settings = 'settings'
}