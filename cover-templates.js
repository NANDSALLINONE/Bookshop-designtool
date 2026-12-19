'use strict';

// Portrait cover artwork has a light, editable title and student-details panel.
const nsCoverTemplates = [
    [-4100, 'Botanical Notebook', 'Nature', 'botanical-notebook'],
    [-4101, 'Orbital Science', 'Science & Space', 'orbital-science'],
    [-4102, 'Colour Blocks', 'Modern & Minimal', 'colour-blocks'],
    [-4103, 'Geometry Grid', 'Mathematics', 'geometry-grid'],
    [-4104, 'Pastel Blooms', 'Floral & Pastel', 'pastel-blooms'],
    [-4105, 'Heritage Literature', 'Languages & Literature', 'heritage-literature']
].map(([id, name, category, artwork]) => ({
    id, name, product:'cover', builtin:true, is_public:true,
    config:{
        category, bg:'cover-art/'+artwork+'.webp', aspect:1460/2065,
        al:'center', bw:0, b1:'#ffffff', b2:'#ffffff',
        rect:{x:15,y:43,w:70,h:19,color:'#ffffff',border:0,stroke:'#ffffff',radius:0}
    }
}));
