// Read the size in pixels from the header of a PNG, GIF, BMP or JPEG file. Null when the format is unknown.
function imageSize(data) {
    if (data.length < 26) return null;
    if (data.readUInt32BE(0) === 0x89504e47) return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
    const start = data.toString('latin1', 0, 3);
    if (start === 'GIF') return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
    // A negative BMP height means that the rows are stored from top to bottom
    if (start.startsWith('BM')) return { width: data.readInt32LE(18), height: Math.abs(data.readInt32LE(22)) };
    if (data.readUInt16BE(0) !== 0xffd8) return null;

    // JPEG: walk through the segments up to the frame header (SOF)
    let i = 2;
    while (i + 9 <= data.length) {
        const marker = data[i + 1];
        if (data[i] !== 0xff || marker === 0xff) i += 1;
        else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
            return { width: data.readUInt16BE(i + 7), height: data.readUInt16BE(i + 5) };
        else i += 2 + data.readUInt16BE(i + 2);
    }
    return null;
}

module.exports = { imageSize };
