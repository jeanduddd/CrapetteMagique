export type MenuProps = {
    name: string;
    handleNameChange: (value: string) => void;
    handleRandomClick: () => void;
    handleCreatePrivateClick: () => void;
    handleJoinPrivateClick: (code: string) => void;
};