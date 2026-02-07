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
    dateCreated?: string;
    dateModified: string;
    itemCount?: number;
    relativePath?: string;
}

export interface AppItem {
    id: string;
    name: string;
    version: string;
    category: string;
    status: 'Ready' | 'Update Available' | 'Updating';
    joinedAt?: string;
    sortOrder?: number;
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
    bytes?: number;
}

export enum NavPage {
    FileExplorer = 'explorer',
    AppManager = 'apps',
    CreamyShelf = 'shelf',
    Settings = 'settings'
}
