export async function extractTextFromFile(file: File): Promise<string | null> {
    if (
        file.type === 'text/plain' || file.type === 'text/csv' ||
        file.type === 'text/html' || file.type === 'text/markdown'
    ) {
        try {
            return (await file.text()).substring(0, 10000);
        } catch (error) {
            console.error('Text extraction error:', error);
            return null;
        }
    }

    return null;
}
